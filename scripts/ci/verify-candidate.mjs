import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildUntrustedEnv,
  buildUntrustedSudoArgs,
  buildVerifyCommands,
  resolvePlaywrightVersion,
  validateVerifyInputs,
} from "./verify-candidate-plan.mjs";

const UNTRUSTED_USER = "bac-verify";
const UNTRUSTED_HOME = `/home/${UNTRUSTED_USER}`;
const CANDIDATE_DIR = `${UNTRUSTED_HOME}/candidate`;

function runChecked(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: ["ignore", "inherit", "inherit"],
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Command failed (${result.status ?? result.signal}): ${command} ${args.join(" ")}`,
    );
  }
}

function runAsUntrusted(
  command,
  args,
  { env, cwd, timeoutMs, capture = false, isolateNetwork = false },
) {
  const fullArgs = buildUntrustedSudoArgs({
    untrustedUser: UNTRUSTED_USER,
    env,
    cwd,
    command,
    args,
    isolateNetwork,
  });
  return spawnSync("sudo", fullArgs, {
    cwd: "/tmp",
    timeout: timeoutMs,
    encoding: "utf8",
    stdio: capture
      ? ["ignore", "pipe", "pipe"]
      : ["ignore", "inherit", "inherit"],
  });
}

function ensureUntrustedUser() {
  const check = spawnSync("id", [UNTRUSTED_USER], { stdio: "ignore" });
  if (check.status !== 0) {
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
}

function installPlaywrightOsDeps() {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const lockfileText = readFileSync("pnpm-lock.yaml", "utf8");
  const version = resolvePlaywrightVersion({
    lockfileText,
    versionRange: pkg.devDependencies?.["@playwright/test"],
  });
  const scratchDir = mkdtempSync(join(tmpdir(), "pw-deps-"));
  try {
    runChecked(
      "npx",
      ["--yes", `playwright@${version}`, "install-deps", "chromium"],
      { cwd: scratchDir },
    );
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

function assertIsolation(env) {
  const sudoTest = runAsUntrusted("sudo", ["-n", "true"], {
    env,
    cwd: UNTRUSTED_HOME,
    timeoutMs: 10_000,
    capture: true,
  });
  if (sudoTest.status === 0) {
    throw new Error("Isolation breach: untrusted user can execute sudo");
  }

  const procTest = runAsUntrusted("cat", [`/proc/${process.pid}/environ`], {
    env,
    cwd: UNTRUSTED_HOME,
    timeoutMs: 10_000,
    capture: true,
  });
  if (procTest.status === 0) {
    throw new Error(
      "Isolation breach: untrusted user read worker /proc environ",
    );
  }

  const envDump = runAsUntrusted("env", [], {
    env,
    cwd: UNTRUSTED_HOME,
    timeoutMs: 10_000,
    capture: true,
  });
  if (envDump.status !== 0) {
    throw new Error(
      `Failed to inspect untrusted environment (status=${String(envDump.status)}, signal=${String(envDump.signal)})`,
    );
  }
  for (const line of envDump.stdout.split("\n")) {
    if (/^(GITHUB_|ACTIONS_|RUNNER_)/.test(line)) {
      throw new Error(
        `Isolation breach: leaked variable ${line.split("=")[0]}`,
      );
    }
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
    const writeProbe = runAsUntrusted(
      "bash",
      ["-c", 'test -w "$1"', "_", target],
      {
        env,
        cwd: UNTRUSTED_HOME,
        timeoutMs: 10_000,
        capture: true,
      },
    );
    if (writeProbe.status === 0) {
      throw new Error(`Isolation breach: untrusted user can write to ${label}`);
    }
  }

  // Verify isolated network namespace keeps 127.0.0.1 loopback functional for
  // Playwright servers while severing all external IPv4 routing (#1046).
  const netIsolationProbe = runAsUntrusted(
    "node",
    [
      "-e",
      [
        'const net = require("node:net");',
        "const srv = net.createServer((s) => s.end()).listen(0, '127.0.0.1', () => {",
        "  const port = srv.address().port;",
        "  const lo = net.createConnection({ host: '127.0.0.1', port }, () => {",
        "    lo.destroy();",
        "    srv.close(() => {",
        "      const ext = net.createConnection({ host: '198.51.100.1', port: 443 });",
        "      ext.setTimeout(1500, () => { ext.destroy(new Error('ETIMEDOUT')); });",
        "      ext.on('connect', () => { console.error('EXTERNAL_CONNECTED'); process.exit(2); });",
        "      ext.on('error', () => { process.exit(0); });",
        "    });",
        "  });",
        "  lo.on('error', (err) => { console.error('LOOPBACK_FAILED', err.message); process.exit(3); });",
        "});",
      ].join(" "),
    ],
    {
      env,
      cwd: UNTRUSTED_HOME,
      timeoutMs: 15_000,
      capture: true,
      isolateNetwork: true,
    },
  );
  if (netIsolationProbe.status !== 0) {
    throw new Error(
      `Network namespace isolation probe failed (status=${String(netIsolationProbe.status)}): ${netIsolationProbe.stderr || netIsolationProbe.stdout}`,
    );
  }
}

function readCandidateGitRef(spec) {
  return execFileSync(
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
      spec,
    ],
    { cwd: "/tmp", encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

function checkoutCandidate(inputs, env) {
  const repoUrl = `https://github.com/${inputs.repository}.git`;
  const ref = `refs/pull/${inputs.prNumber}/merge`;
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
      throw new Error(
        `Candidate checkout step failed: ${cmd} ${args.join(" ")}`,
      );
    }
  }

  const actualHead = readCandidateGitRef("HEAD");
  const actualTree = readCandidateGitRef("HEAD^{tree}");

  if (actualHead !== inputs.expectedMergeSha) {
    throw new Error(
      `Merge ref moved: expected ${inputs.expectedMergeSha}, got ${actualHead}`,
    );
  }
  if (actualTree !== inputs.expectedTreeSha) {
    throw new Error(
      `Tree mismatch: expected ${inputs.expectedTreeSha}, got ${actualTree}`,
    );
  }
}

function cleanupUntrustedProcesses() {
  spawnSync("sudo", ["-n", "pkill", "-KILL", "-u", UNTRUSTED_USER], {
    cwd: "/tmp",
    stdio: "ignore",
  });
}

async function main() {
  const inputs = validateVerifyInputs({
    repository: process.env.REPOSITORY,
    prNumber: process.env.PR_NUMBER,
    expectedMergeSha: process.env.EXPECTED_MERGE_SHA,
    expectedTreeSha: process.env.EXPECTED_TREE_SHA,
    fullMatch: process.env.FULL_MATCH,
  });

  installPlaywrightOsDeps();
  ensureUntrustedUser();

  const env = buildUntrustedEnv({
    homeDir: UNTRUSTED_HOME,
    pathEnv: process.env.PATH,
  });

  try {
    assertIsolation(env);
    checkoutCandidate(inputs, env);

    const commands = buildVerifyCommands({ fullMatch: inputs.fullMatch });
    for (const step of commands) {
      console.log(
        `==> [${step.name}${step.isolateNetwork ? " (net-isolated)" : ""}] ${step.command} ${step.args.join(" ")}`,
      );
      const res = runAsUntrusted(step.command, step.args, {
        env,
        cwd: CANDIDATE_DIR,
        timeoutMs: step.timeoutMs,
        isolateNetwork: step.isolateNetwork,
      });
      if (res.error) throw res.error;
      if (res.status !== 0) {
        throw new Error(
          `Verification step ${step.name} failed with exit ${res.status ?? res.signal}`,
        );
      }
    }

    const postTree = readCandidateGitRef("HEAD^{tree}");
    if (postTree !== inputs.expectedTreeSha) {
      throw new Error(
        `Post-verification HEAD tree changed: expected ${inputs.expectedTreeSha}, got ${postTree}`,
      );
    }

    const status = execFileSync(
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
        "status",
        "--porcelain",
      ],
      { cwd: "/tmp", encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
    if (status) {
      throw new Error(`Verification left dirty working tree:\n${status}`);
    }
  } finally {
    cleanupUntrustedProcesses();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
