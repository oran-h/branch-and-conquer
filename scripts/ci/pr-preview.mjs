import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyVercelOutput } from "../vercel-output.mjs";
import {
  assertPrNumber,
  assertRepository,
  assertSha,
  createGitHubClient,
} from "./github.mjs";
import { buildUntrustedEnv } from "./verify-candidate-plan.mjs";

const UNTRUSTED_USER = "bac-verify";
const UNTRUSTED_HOME = `/home/${UNTRUSTED_USER}`;
const CANDIDATE_DIR = `${UNTRUSTED_HOME}/candidate`;
const MAX_STATIC_FILES = 1000;
const MAX_STATIC_BYTES = 50_000_000;

export function assertOpenPullAtHead(pr, expectedHeadSha) {
  const sha = assertSha(expectedHeadSha, "expected head SHA");
  if (!pr || pr.state !== "open") {
    throw new Error("Pull request is not open");
  }
  if (pr.head?.sha !== sha) {
    throw new Error(
      `Pull request head moved: expected ${sha}, live is ${String(pr.head?.sha)}`,
    );
  }
  return { prNumber: assertPrNumber(pr.number), headSha: sha };
}

function vercelSourceToRouteSrc(source) {
  const raw = String(source ?? "");
  if (raw === "/(.*)") return "^(?:/(.*))$";
  if (raw.endsWith("/(.*)")) {
    const prefix = raw.slice(0, -"/(.*)".length);
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return `^${escaped}(?:/(.*))$`;
  }
  const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return `^${escaped}$`;
}

export function buildVercelPrebuiltConfig(vercelJson = null) {
  const headerRules = Array.isArray(vercelJson?.headers)
    ? vercelJson.headers
    : null;
  if (!headerRules || headerRules.length === 0) {
    return {
      version: 3,
      routes: [
        {
          src: "^/assets(?:/(.*))$",
          headers: {
            "Cache-Control": "public, max-age=31536000, immutable",
          },
          continue: true,
        },
        { handle: "filesystem" },
      ],
    };
  }
  const routes = [];
  for (const rule of headerRules) {
    if (!rule || typeof rule !== "object" || !Array.isArray(rule.headers)) {
      continue;
    }
    const headers = {};
    for (const entry of rule.headers) {
      if (
        entry &&
        typeof entry.key === "string" &&
        typeof entry.value === "string"
      ) {
        headers[entry.key] = entry.value;
      }
    }
    if (Object.keys(headers).length > 0) {
      routes.push({
        src: vercelSourceToRouteSrc(rule.source),
        headers,
        continue: true,
      });
    }
  }
  routes.push({ handle: "filesystem" });
  return {
    version: 3,
    routes,
  };
}

function walkRegularFiles(rootDir) {
  if (!existsSync(rootDir)) {
    throw new Error("Build directory does not exist");
  }
  const rootStat = lstatSync(rootDir);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error("Build directory must be a regular directory");
  }

  const files = [];
  let totalBytes = 0;

  function visit(currentDir, prefix = "") {
    for (const entryName of readdirSync(currentDir).sort()) {
      const fullPath = join(currentDir, entryName);
      const stat = lstatSync(fullPath);
      const relPosix = prefix ? `${prefix}/${entryName}` : entryName;
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlinks are forbidden in static output: ${relPosix}`);
      }
      if (stat.isDirectory()) {
        visit(fullPath, relPosix);
        continue;
      }
      if (!stat.isFile()) {
        throw new Error(`Unsupported entry in static output: ${relPosix}`);
      }
      totalBytes += stat.size;
      if (files.length >= MAX_STATIC_FILES || totalBytes > MAX_STATIC_BYTES) {
        throw new Error("Static bundle exceeds file count or byte budget");
      }
      files.push({ fullPath, relPosix, size: stat.size });
    }
  }

  visit(rootDir);
  return files;
}

export function preparePrebuiltFromDist({
  distDir,
  outDir,
  expectedRevision,
  vercelJson,
}) {
  const sha = assertSha(expectedRevision, "expected revision");
  const entries = walkRegularFiles(distDir);

  const buildInfoEntry = entries.find((e) => e.relPosix === "build-info.json");
  if (!buildInfoEntry) {
    throw new Error("Missing build-info.json in static output");
  }
  const buildInfo = JSON.parse(readFileSync(buildInfoEntry.fullPath, "utf8"));
  if (buildInfo?.revision !== sha) {
    throw new Error(
      `Build revision mismatch: expected ${sha}, got ${String(buildInfo?.revision)}`,
    );
  }

  rmSync(outDir, { recursive: true, force: true });
  const staticDir = join(outDir, "static");
  mkdirSync(staticDir, { recursive: true });

  const copiedFiles = [];
  for (const entry of entries) {
    const dst = join(staticDir, ...entry.relPosix.split("/"));
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(entry.fullPath, dst);
    copiedFiles.push(entry.relPosix);
  }

  const config = buildVercelPrebuiltConfig(vercelJson);
  writeFileSync(
    join(outDir, "config.json"),
    `${JSON.stringify(config, null, 2)}\n`,
    "utf8",
  );

  const problems = verifyVercelOutput({
    config,
    vercelJson,
    files: copiedFiles,
  });
  if (problems.length > 0) {
    throw new Error(`Invalid prebuilt output: ${problems.join("; ")}`);
  }

  return { fileCount: copiedFiles.length };
}

export function verifyPrebuiltOutputDir({
  outputDir,
  expectedRevision,
  vercelJson,
}) {
  const sha = assertSha(expectedRevision, "expected revision");
  const rootEntries = walkRegularFiles(outputDir);
  const configPath = join(outputDir, "config.json");
  if (!existsSync(configPath)) {
    throw new Error("Missing config.json in prebuilt output");
  }
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const staticDir = join(outputDir, "static");
  const staticEntries = walkRegularFiles(staticDir);

  const buildInfoEntry = staticEntries.find(
    (e) => e.relPosix === "build-info.json",
  );
  if (!buildInfoEntry) {
    throw new Error("Missing build-info.json in prebuilt static output");
  }
  const buildInfo = JSON.parse(readFileSync(buildInfoEntry.fullPath, "utf8"));
  if (buildInfo?.revision !== sha) {
    throw new Error(
      `Prebuilt revision mismatch: expected ${sha}, got ${String(buildInfo?.revision)}`,
    );
  }

  const problems = verifyVercelOutput({
    config,
    vercelJson,
    files: staticEntries.map((e) => e.relPosix),
  });
  if (problems.length > 0) {
    throw new Error(
      `Prebuilt output verification failed: ${problems.join("; ")}`,
    );
  }

  return {
    totalFiles: rootEntries.length,
    staticFiles: staticEntries.length,
  };
}

export function verifyPreviewDeploymentJson(raw, { orgId, projectId }) {
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid Vercel preview deploy JSON");
  }
  if (parsed.target === "production") {
    throw new Error(
      "Refusing deployment: preview workflow unexpectedly targeted production",
    );
  }
  if (parsed.readyState && parsed.readyState !== "READY") {
    throw new Error(
      `Preview deployment is not READY: ${String(parsed.readyState)}`,
    );
  }
  if (projectId && parsed.projectId && parsed.projectId !== projectId) {
    throw new Error("Preview deployment projectId mismatch");
  }
  const teamId = parsed.team?.id ?? parsed.accountId;
  if (orgId && teamId && teamId !== orgId) {
    throw new Error("Preview deployment orgId mismatch");
  }
  const rawUrl = typeof parsed.url === "string" ? parsed.url.trim() : "";
  if (!rawUrl) {
    throw new Error("Preview deployment output did not include a URL");
  }
  const previewUrl = rawUrl.startsWith("https://")
    ? rawUrl
    : `https://${rawUrl.replace(/^https?:\/\//, "")}`;
  return {
    id: parsed.id ?? "",
    url: previewUrl,
  };
}

function runChecked(command, args, options = {}) {
  const res = spawnSync(command, args, {
    stdio: ["ignore", "inherit", "inherit"],
    ...options,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(
      `Command failed (${res.status ?? res.signal}): ${command} ${args.join(" ")}`,
    );
  }
}

function runAsUntrusted(
  command,
  args,
  { env, cwd, timeoutMs, capture = false },
) {
  const envEntries = Object.entries(env).map(([k, v]) => `${k}=${v}`);
  return spawnSync(
    "sudo",
    [
      "-n",
      "runuser",
      "-u",
      UNTRUSTED_USER,
      "--",
      "env",
      "-i",
      ...envEntries,
      "bash",
      "-c",
      'cd "$1" && shift && exec "$@"',
      "_",
      cwd,
      command,
      ...args,
    ],
    {
      cwd: "/tmp",
      timeout: timeoutMs,
      encoding: "utf8",
      stdio: capture
        ? ["ignore", "pipe", "pipe"]
        : ["ignore", "inherit", "inherit"],
    },
  );
}

function setupUntrustedUserAndAssertIsolation(env) {
  if (spawnSync("id", [UNTRUSTED_USER], { stdio: "ignore" }).status !== 0) {
    runChecked("sudo", [
      "-n",
      "useradd",
      "-m",
      "-s",
      "/bin/bash",
      UNTRUSTED_USER,
    ]);
  }
  runChecked("sudo", ["-n", "rm", "-rf", CANDIDATE_DIR]);
  runChecked("sudo", ["-n", "mkdir", "-p", CANDIDATE_DIR]);
  runChecked("sudo", [
    "-n",
    "chown",
    "-R",
    `${UNTRUSTED_USER}:${UNTRUSTED_USER}`,
    UNTRUSTED_HOME,
  ]);
  runChecked("sudo", ["-n", "chmod", "700", UNTRUSTED_HOME]);

  if (
    runAsUntrusted("sudo", ["-n", "true"], {
      env,
      cwd: UNTRUSTED_HOME,
      timeoutMs: 10_000,
      capture: true,
    }).status === 0
  ) {
    throw new Error("Isolation breach: untrusted user can execute sudo");
  }
  if (
    runAsUntrusted("cat", [`/proc/${process.pid}/environ`], {
      env,
      cwd: UNTRUSTED_HOME,
      timeoutMs: 10_000,
      capture: true,
    }).status === 0
  ) {
    throw new Error("Isolation breach: untrusted user read worker environ");
  }

  const protectedTargets = [
    ["workspace", process.cwd()],
    ["GITHUB_OUTPUT", process.env.GITHUB_OUTPUT],
    ["GITHUB_ENV", process.env.GITHUB_ENV],
    ["GITHUB_PATH", process.env.GITHUB_PATH],
    ["GITHUB_STEP_SUMMARY", process.env.GITHUB_STEP_SUMMARY],
    ["GITHUB_STATE", process.env.GITHUB_STATE],
  ].filter(([, target]) => Boolean(target));

  for (const [label, target] of protectedTargets) {
    if (
      runAsUntrusted("bash", ["-c", 'test -w "$1"', "_", target], {
        env,
        cwd: UNTRUSTED_HOME,
        timeoutMs: 10_000,
        capture: true,
      }).status === 0
    ) {
      throw new Error(`Isolation breach: untrusted user can write to ${label}`);
    }
  }
}

async function main() {
  const mode = process.argv[2];
  const repository = assertRepository(process.env.REPOSITORY);
  const prNumber = assertPrNumber(process.env.PR_NUMBER);
  const headSha = assertSha(process.env.HEAD_SHA, "HEAD_SHA");

  if (mode === "verify-pr-head") {
    const client = createGitHubClient({ token: process.env.GH_TOKEN });
    const pr = await client.getPull(repository, prNumber);
    assertOpenPullAtHead(pr, headSha);
    console.log(`Verified PR #${prNumber} is open at ${headSha}`);
    return;
  }

  if (mode === "build-isolated") {
    const outputDir = resolve(process.env.OUTPUT_DIR ?? "");
    if (!process.env.OUTPUT_DIR) {
      throw new Error("OUTPUT_DIR is required");
    }
    const vercelJson = JSON.parse(readFileSync("vercel.json", "utf8"));
    const env = {
      ...buildUntrustedEnv({
        homeDir: UNTRUSTED_HOME,
        pathEnv: process.env.PATH,
      }),
      VERCEL_GIT_COMMIT_SHA: headSha,
    };
    setupUntrustedUserAndAssertIsolation(env);

    try {
      const repoUrl = `https://github.com/${repository}.git`;
      const ref = `refs/pull/${prNumber}/head`;
      for (const [cmd, args] of [
        ["git", ["init", "-q", CANDIDATE_DIR]],
        ["git", ["-C", CANDIDATE_DIR, "fetch", "--depth=1", repoUrl, ref]],
        ["git", ["-C", CANDIDATE_DIR, "checkout", "--detach", "FETCH_HEAD"]],
      ]) {
        const res = runAsUntrusted(cmd, args, {
          env,
          cwd: UNTRUSTED_HOME,
          timeoutMs: 5 * 60 * 1000,
        });
        if (res.status !== 0) {
          throw new Error(`Preview checkout step failed: ${cmd}`);
        }
      }

      const actualHead = execFileSync(
        "sudo",
        [
          "-n",
          "runuser",
          "-u",
          UNTRUSTED_USER,
          "--",
          "git",
          "-C",
          CANDIDATE_DIR,
          "rev-parse",
          "HEAD",
        ],
        { cwd: "/tmp", encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ).trim();
      if (actualHead !== headSha) {
        throw new Error(
          `Preview head mismatch: expected ${headSha}, got ${actualHead}`,
        );
      }

      for (const [cmd, args, timeoutMs] of [
        ["pnpm", ["install", "--frozen-lockfile"], 10 * 60 * 1000],
        ["pnpm", ["build"], 10 * 60 * 1000],
      ]) {
        const res = runAsUntrusted(cmd, args, {
          env,
          cwd: CANDIDATE_DIR,
          timeoutMs,
        });
        if (res.status !== 0) {
          throw new Error(
            `Preview build step failed: ${cmd} ${args.join(" ")}`,
          );
        }
      }
    } finally {
      spawnSync("sudo", ["-n", "pkill", "-KILL", "-u", UNTRUSTED_USER], {
        cwd: "/tmp",
        stdio: "ignore",
      });
    }

    runChecked("sudo", ["-n", "chmod", "-R", "a+rX", UNTRUSTED_HOME]);

    const result = preparePrebuiltFromDist({
      distDir: join(CANDIDATE_DIR, "apps/web/dist"),
      outDir: outputDir,
      expectedRevision: headSha,
      vercelJson,
    });
    console.log(
      `Prepared verified preview prebuilt (${result.fileCount} static files)`,
    );
    return;
  }

  if (mode === "verify-prebuilt") {
    const outputDir = resolve(process.argv[3] ?? ".vercel/output");
    const vercelJson = JSON.parse(readFileSync("vercel.json", "utf8"));
    const summary = verifyPrebuiltOutputDir({
      outputDir,
      expectedRevision: headSha,
      vercelJson,
    });
    console.log(
      `Verified prebuilt preview directory (${summary.staticFiles} static files)`,
    );
    return;
  }

  if (mode === "verify-preview-deploy") {
    const deployJsonPath = resolve(process.argv[3] ?? "");
    const raw = readFileSync(deployJsonPath, "utf8");
    const deployed = verifyPreviewDeploymentJson(raw, {
      orgId: process.env.VERCEL_ORG_ID,
      projectId: process.env.VERCEL_PROJECT_ID,
    });
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `### Pull Request Preview (#${prNumber})\n\n- **Head SHA:** \`${headSha}\`\n- **Preview URL:** ${deployed.url}\n`,
        "utf8",
      );
    }
    console.log(
      `Verified preview deployment for #${prNumber}: ${deployed.url}`,
    );
    return;
  }

  throw new Error(`Unknown pr-preview mode: ${String(mode)}`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
