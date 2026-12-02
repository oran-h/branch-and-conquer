import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  lstatSync,
  openSync,
  closeSync,
  rmSync,
  renameSync,
} from "node:fs";
import { resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  personalClient,
  repoPath,
  candidate,
  branchUpdateCandidate,
  commentsFor,
  filesFor,
  personalEnvironment,
} from "./github.mjs";
import {
  REPOSITORY,
  MAINTAINER_ID,
  MARKER,
  REQUIRED,
  matchingReceipt,
} from "./receipt.mjs";
import {
  browserTiming,
  requirementsFor,
  requirementsDigest,
  matchingControlReview,
  maintenanceOnly,
  needsControlReview,
} from "./policy.mjs";
import {
  ReleaseLedger,
  assertMayMerge,
  freezeRelease,
} from "./release-state.mjs";
import { publishRelease, rollbackRelease } from "./release.mjs";
import { ensureHistoryProtection } from "./history-protection.mjs";
import { pruneSnapshots } from "./retention.mjs";
import { staticPublisherConfig } from "./publisher-config.mjs";
import { deploymentManifest } from "./deployed-assets.mjs";
import { matchEvidence } from "./match-evidence.mjs";
import { readArtifact } from "./artifacts.mjs";
import { equivalentBuilds } from "./build-equivalence.mjs";
import { candidateEvidenceMatches } from "./candidate-evidence.mjs";
import { storagePath, workspaceStorage } from "./storage.mjs";
import { planQueue } from "./queue-plan.mjs";
import {
  IntegrationLedger,
  assertMayVerifyMain,
  verifiedIntegration,
  failedIntegration,
  pendingIntegration,
  unavailableIntegration,
  assertHealthyMain,
} from "./integration-state.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const STATE = resolve(ROOT, "output/maintainer");
const DOCKER = process.env.BAC_DOCKER_BIN || "docker";
const SOCKET = `unix://${process.env.HOME}/.docker/run/docker.sock`;
const IMAGE = "bac-maintainer:node24-pw1.65.0";
mkdirSync(STATE, { recursive: true });
const dockerConfig = resolve(STATE, "docker-config");
mkdirSync(dockerConfig, { recursive: true });
writeFileSync(
  resolve(dockerConfig, "config.json"),
  JSON.stringify({
    cliPluginsExtraDirs: [
      "/Applications/Docker.app/Contents/Resources/cli-plugins",
    ],
  }),
);
const [action, ...args] = process.argv.slice(2);
const [number, ...flags] = args;
const option = (name) =>
  args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
let ledger, integration;
const { api, token } = await personalClient();
const hash = (data) => createHash("sha256").update(data).digest("hex");
const load = (path) =>
  existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
const save = (path, value) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: "inherit",
    env: personalEnvironment(process.env),
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error(`${command} failed (${result.status})`);
    error.exitCode = result.status;
    throw error;
  }
  return result.stdout?.trim();
}
function git(args, cwd, authenticated = false) {
  const env = {
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_TRACE: "0",
    GIT_TRACE_CURL: "0",
    ...(authenticated
      ? {
          GIT_CONFIG_COUNT: "1",
          GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
          GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
        }
      : {}),
  };
  return run("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
}
function docker(args, options) {
  workspaceStorage(STATE);
  return run(
    DOCKER,
    ["--config", dockerConfig, "--host", SOCKET, ...args],
    options,
  );
}
function digestBuild(work) {
  const root = resolve(work, "apps/web/dist");
  if (lstatSync(root).isSymbolicLink() || !lstatSync(root).isDirectory())
    throw new Error(
      "Build root must be a regular directory in the tested snapshot",
    );
  const digest = createHash("sha256");
  let count = 0;
  function walk(path) {
    for (const name of readdirSync(path).sort()) {
      const file = resolve(path, name),
        stat = lstatSync(file);
      if (stat.isSymbolicLink())
        throw new Error("Build artifacts must not contain symlinks");
      if (stat.isDirectory()) walk(file);
      else if (stat.isFile()) {
        digest.update(relative(root, file) + "\0");
        digest.update(readFileSync(file));
        count++;
      } else throw new Error("Unexpected artifact type");
    }
  }
  walk(root);
  if (!count) throw new Error("Empty production build");
  return digest.digest("hex");
}
function clean(work) {
  if (git(["status", "--porcelain", "--untracked-files=normal"], work))
    throw new Error("Checks changed source files; verification refused");
}
function container(work, command, network, log) {
  const args = [
    "run",
    "--rm",
    "--label",
    "bac-maintainer=true",
    "--network",
    network,
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--pids-limit=512",
    "--cpus=4",
    "--memory=4g",
    "--shm-size=1g",
    "--env",
    "GIT_CONFIG_COUNT=1",
    "--env",
    "GIT_CONFIG_KEY_0=safe.directory",
    "--env",
    "GIT_CONFIG_VALUE_0=/work",
    "--tmpfs",
    "/tmp:rw,nosuid,nodev,size=512m",
    "--tmpfs",
    "/root:rw,nosuid,nodev,size=256m",
    "--mount",
    `type=bind,source=${work},target=/work`,
    "--mount",
    `type=bind,source=${resolve(work, ".git")},target=/work/.git,readonly`,
    "--mount",
    "type=volume,source=bac-review-package-store,target=/pnpm-store",
    IMAGE,
    "sh",
    "-lc",
    command,
  ];
  docker(args, log ? { stdio: ["ignore", log, log] } : {});
}
function prepare(sha, ref) {
  const mirror = storagePath(STATE, "mirror.git");
  if (!existsSync(mirror)) {
    git(["init", "--bare", mirror], ROOT);
    git(
      ["remote", "add", "origin", `https://github.com/${REPOSITORY}.git`],
      mirror,
    );
  }
  git(["fetch", "--depth=1", "origin", ref], mirror, true);
  if (git(["rev-parse", "FETCH_HEAD"], mirror) !== sha)
    throw new Error("Source changed during fetch");
  git(["update-ref", "refs/heads/review-source", sha], mirror);
  const dir = resolve(storagePath(STATE, "runs"), sha);
  mkdirSync(dir, { recursive: true });
  const work = resolve(dir, "source");
  if (!existsSync(work)) {
    git(["clone", "--no-hardlinks", "--no-checkout", mirror, work], ROOT);
    git(
      ["remote", "set-url", "origin", `https://github.com/${REPOSITORY}.git`],
      work,
    );
    git(["checkout", "--detach", sha], work);
  }
  if (git(["rev-parse", "HEAD"], work) !== sha)
    throw new Error("Wrong local revision");
  return { dir, work };
}
function verificationEnvironment() {
  const harnessDigest = hash(
    Buffer.concat(
      [
        ...readdirSync(resolve(ROOT, "scripts/maintainer")).filter(
          (name) => name.endsWith(".mjs") && !name.endsWith(".test.mjs"),
        ),
        "Dockerfile",
      ]
        .sort()
        .map((name) => readFileSync(resolve(ROOT, "scripts/maintainer", name))),
    ),
  );
  const imageId = docker(["image", "inspect", IMAGE, "--format", "{{.Id}}"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { harnessDigest, imageId };
}
async function verify(sha, ref, metadata, requirements = requirementsFor([])) {
  const { dir, work } = prepare(sha, ref);
  const resultPath = resolve(dir, "result.json");
  const cached = load(resultPath);
  const fullMatch = requirements.fullMatch || args.includes("--full-match");
  function cachedMatch() {
    try {
      return (
        cached.matchEvidence?.reportDigest ===
        matchEvidence(readArtifact(work, "output/full-match-report.json"))
          .reportDigest
      );
    } catch {
      return false;
    }
  }
  const { harnessDigest, imageId } = verificationEnvironment();
  if (
    !args.includes("--fresh") &&
    cached?.passed &&
    cached.requirementsDigest === requirementsDigest(requirements) &&
    Object.entries(metadata).every(([key, value]) => cached[key] === value) &&
    existsSync(resolve(work, "node_modules")) &&
    existsSync(resolve(work, "apps/web/dist/build-info.json")) &&
    cached.imageId === imageId &&
    cached.harnessDigest === harnessDigest &&
    REQUIRED.every((command) =>
      cached.checks?.some(
        (check) => check.command === command && check.exitCode === 0,
      ),
    ) &&
    existsSync(resolve(dir, "checks.log")) &&
    cached.logDigest === hash(readFileSync(resolve(dir, "checks.log"))) &&
    (!fullMatch || (cached.fullMatch && cachedMatch()))
  ) {
    clean(work);
    if (digestBuild(work) === cached.buildDigest) {
      console.log(
        "Reusing exact-revision local evidence; no source or build changed",
      );
      return { ...cached, dir, work };
    }
  }
  const logPath = resolve(dir, "checks.log"),
    fd = openSync(logPath, "w");
  const result = {
    schema: 1,
    repository: REPOSITORY,
    policyVersion: requirements.policyVersion,
    requirementsDigest: requirementsDigest(requirements),
    ...metadata,
    imageId,
    harnessDigest,
    fullMatch,
    startedAt: new Date().toISOString(),
    checks: [],
    passed: false,
  };
  save(resultPath, result);
  try {
    clean(work);
    console.log(`Installing isolated dependencies for ${sha}`);
    container(
      work,
      "pnpm install --frozen-lockfile --store-dir /pnpm-store",
      "bridge",
      fd,
    );
    for (const command of [
      ...REQUIRED,
      ...(fullMatch ? ["pnpm test:match"] : []),
    ]) {
      console.log(
        `Running ${command} (container has no external network or host credentials)`,
      );
      const started = Date.now();
      try {
        if (command === "pnpm test:match") {
          rmSync(resolve(work, "output/full-match-report.json"), {
            force: true,
          });
          container(
            work,
            "PLAYWRIGHT_JSON_OUTPUT_NAME=output/full-match-report.json pnpm test:match --reporter=json",
            "none",
            fd,
          );
          result.matchEvidence = matchEvidence(
            readArtifact(work, "output/full-match-report.json"),
          );
        } else container(work, command, "none", fd);
      } catch (error) {
        // Docker setup/provider/resource failures are not evidence of a code
        // regression. A completed command's failing checks are.
        if (error.exitCode > 0 && error.exitCode < 125)
          error.failedCheck = command;
        throw error;
      }
      result.checks.push({
        command,
        exitCode: 0,
        seconds: Math.ceil((Date.now() - started) / 1000),
      });
    }
    result.browserTiming = browserTiming(result.checks, fullMatch);
    clean(work);
    const build = JSON.parse(
      readArtifact(work, "apps/web/dist/build-info.json", 65536).toString(),
    );
    if (build.revision !== sha)
      throw new Error("Build does not identify tested revision");
    result.buildDigest = digestBuild(work);
    result.completedAt = new Date().toISOString();
    result.passed = true;
  } finally {
    closeSync(fd);
    result.finishedAt = new Date().toISOString();
    result.seconds =
      (Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000;
    result.logDigest = hash(readFileSync(logPath));
    save(resultPath, result);
    console.log(`Evidence: ${resultPath}`);
  }
  return { ...result, dir, work };
}
async function checkedPr() {
  const current = await candidate(api, number);
  const { pr, tree } = current;
  const files = await filesFor(api, number);
  const requirements = requirementsFor(files);
  const compared = await api(
    `${repoPath}/compare/${pr.base.sha}...${pr.head.sha}`,
  );
  if (compared.behind_by)
    throw new Error(
      "PR branch is behind main; update the branch before reviewing and testing",
    );
  const result = await verify(
    pr.merge_commit_sha,
    `refs/pull/${number}/merge`,
    {
      pr: pr.number,
      head: pr.head.sha,
      base: pr.base.sha,
      merge: pr.merge_commit_sha,
      tree,
    },
    requirements,
  );
  const fresh = await candidate(api, number);
  if (
    fresh.pr.head.sha !== pr.head.sha ||
    fresh.pr.base.sha !== pr.base.sha ||
    fresh.pr.merge_commit_sha !== pr.merge_commit_sha
  )
    throw new Error("PR changed while testing; evidence is stale");
  return { ...fresh, result, requirements, files };
}

function checkedControlReview(checked) {
  const proof = load(resolve(checked.result.dir, "control-review.json"));
  if (
    (needsControlReview(checked.requirements) ||
      checked.pr.user.id === MAINTAINER_ID) &&
    !matchingControlReview(
      proof,
      checked.pr,
      checked.tree,
      checked.requirements,
    )
  )
    throw new Error(
      "An additional control review is required: run review-controls on this exact tested candidate",
    );
  return proof;
}
async function saveReviewed(number) {
  const pr = await api(`${repoPath}/pulls/${number}`);
  save(resolve(STATE, `reviewed-${number}.json`), {
    head: pr.head.sha,
    base: pr.base.sha,
    updatedAt: pr.updated_at,
  });
}
async function mainRef() {
  return (await api(`${repoPath}/git/ref/heads/main`)).object.sha;
}
async function checkOwnerReview(pr) {
  const data = await api("/graphql", "POST", {
    query:
      'query($n:Int!){repository(owner:"oran-h",name:"branch-and-conquer"){pullRequest(number:$n){reviewDecision reviewThreads(first:100){nodes{isResolved} pageInfo{hasNextPage}}}}}',
    variables: { n: pr.number },
  });
  const review = data.data?.repository?.pullRequest;
  if (
    review?.reviewDecision !== "APPROVED" ||
    review.reviewThreads.pageInfo.hasNextPage ||
    review.reviewThreads.nodes.some((t) => !t.isResolved)
  )
    throw new Error(
      "Approval or resolved review conversations are still required",
    );
}
const production = "https://branch-and-conquer.david-kalmanson.workers.dev";
function wrangler(args, capture = false) {
  staticPublisherConfig(readFileSync(resolve(ROOT, "wrangler.jsonc"), "utf8"));
  const tools = storagePath(STATE, "tools");
  mkdirSync(tools, { recursive: true });
  return run(
    "npx",
    [
      "--yes",
      "wrangler@4.159.0",
      ...args,
      "--config",
      resolve(ROOT, "wrangler.jsonc"),
    ],
    {
      cwd: tools,
      env: {
        ...personalEnvironment(process.env),
        ...(process.env.CLOUDFLARE_ACCOUNT_ID
          ? { CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID }
          : {}),
        NPM_CONFIG_CACHE: storagePath(STATE, "npm-cache"),
      },
      ...(capture ? { stdio: ["ignore", "pipe", "pipe"] } : {}),
    },
  );
}
async function currentVersion() {
  const response = JSON.parse(
    wrangler(["deployments", "list", "--json"], true),
  );
  const deployments = Array.isArray(response) ? response : response.deployments;
  const latest = [...deployments].sort((a, b) =>
    b.created_on.localeCompare(a.created_on),
  )[0];
  if (latest?.versions?.length !== 1 || latest.versions[0].percentage !== 100)
    throw new Error(
      "A single production version is required for recorded recovery",
    );
  return latest.versions[0].version_id;
}
async function commitRequirements(sha) {
  const files = [];
  for (let page = 1; ; page++) {
    const commit = await api(
      `${repoPath}/commits/${sha}?per_page=100&page=${page}`,
    );
    files.push(...commit.files);
    if (commit.files.length < 100) break;
    if (page >= 30)
      throw new Error(
        "Release diff is too large for complete verification policy; split it into reviewed steps",
      );
  }
  return requirementsFor(files);
}
async function adoptCandidate(revision, tree, requirements) {
  if (args.includes("--fresh") || args.includes("--full-match")) return null;
  const proof =
    integration.state.current?.revision === revision
      ? integration.state.current.candidateEvidence
      : null;
  if (
    !proof ||
    proof.tree !== tree ||
    !/^[a-f0-9]{40}$/.test(proof.merge ?? "")
  )
    return null;
  const candidateDir = resolve(storagePath(STATE, "runs"), proof.merge);
  const candidateWork = resolve(candidateDir, "source");
  const tested = load(resolve(candidateDir, "result.json"));
  const { harnessDigest, imageId } = verificationEnvironment();
  if (
    !candidateEvidenceMatches(
      proof,
      tested,
      requirements,
      harnessDigest,
      imageId,
    )
  )
    return null;
  try {
    if (
      !existsSync(resolve(candidateWork, "node_modules")) ||
      hash(readFileSync(resolve(candidateDir, "checks.log"))) !==
        tested.logDigest ||
      digestBuild(candidateWork) !== tested.buildDigest ||
      git(["rev-parse", "HEAD^{tree}"], candidateWork) !== tree
    )
      return null;
    clean(candidateWork);
    if (
      requirements.fullMatch &&
      matchEvidence(
        readArtifact(candidateWork, "output/full-match-report.json"),
      ).reportDigest !== tested.matchEvidence?.reportDigest
    )
      return null;
  } catch {
    return null;
  }
  const { dir, work } = prepare(revision, revision);
  if (git(["rev-parse", "HEAD^{tree}"], work) !== tree)
    throw new Error("Actual-main source tree changed");
  clean(work);
  const cached = load(resolve(dir, "result.json"));
  if (
    cached?.passed &&
    cached.main === revision &&
    cached.evidenceOrigin?.merge === proof.merge &&
    cached.evidenceOrigin.logDigest === tested.logDigest &&
    cached.harnessDigest === harnessDigest &&
    cached.imageId === imageId &&
    cached.requirementsDigest === requirementsDigest(requirements) &&
    existsSync(resolve(work, "node_modules")) &&
    existsSync(resolve(dir, "adoption-build.log")) &&
    existsSync(resolve(work, "apps/web/dist/build-info.json")) &&
    hash(readFileSync(resolve(dir, "adoption-build.log"))) ===
      cached.logDigest &&
    digestBuild(work) === cached.buildDigest
  ) {
    equivalentBuilds(candidateWork, proof.merge, work, revision);
    console.log(
      "Reusing actual-main build and explicitly inherited candidate tests",
    );
    return { ...cached, dir, work };
  }
  // Preserve any previous actual-main failure; normal failure guards also refuse
  // quarantined revisions before reaching this function.
  if (cached && !cached.passed) return null;
  const logPath = resolve(dir, "adoption-build.log"),
    fd = openSync(logPath, "w");
  const started = Date.now();
  let equivalence;
  try {
    container(
      work,
      "pnpm install --frozen-lockfile --store-dir /pnpm-store",
      "bridge",
      fd,
    );
    try {
      container(work, "pnpm build", "none", fd);
    } catch (error) {
      if (error.exitCode > 0 && error.exitCode < 125)
        error.failedCheck = "pnpm build";
      throw error;
    }
    clean(work);
    try {
      equivalence = equivalentBuilds(
        candidateWork,
        proof.merge,
        work,
        revision,
      );
    } catch (error) {
      save(resolve(dir, "equivalence-fallback.json"), {
        revision,
        candidate: proof.merge,
        reason: error.message,
        at: new Date().toISOString(),
      });
      console.log(
        "Build equivalence not established; running full actual-main verification",
      );
      return null;
    }
  } finally {
    closeSync(fd);
  }
  const result = {
    schema: 1,
    repository: REPOSITORY,
    main: revision,
    policyVersion: requirements.policyVersion,
    requirementsDigest: requirementsDigest(requirements),
    imageId,
    harnessDigest,
    passed: true,
    checks: [
      {
        command: "pnpm build",
        exitCode: 0,
        seconds: Math.ceil((Date.now() - started) / 1000),
      },
    ],
    evidenceOrigin: {
      ...proof,
      kind: "tested-identical-tree",
      checks: tested.checks,
      fullMatch: tested.fullMatch,
      matchEvidence: tested.matchEvidence,
    },
    equivalence,
    buildDigest: digestBuild(work),
    logDigest: hash(readFileSync(logPath)),
    completedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  save(resolve(dir, "result.json"), result);
  console.log(
    `Actual-main build matches candidate; inherited tests: ${proof.merge}`,
  );
  return { ...result, dir, work };
}
async function verifyMain(sha = undefined) {
  const revision = sha ?? (await mainRef());
  if (revision !== (await mainRef()))
    throw new Error("Only current main can establish integration health");
  assertMayVerifyMain(integration.state, ledger.state, revision);
  const commit = await api(`${repoPath}/git/commits/${revision}`);
  const requirements = await commitRequirements(revision);
  let result;
  try {
    result =
      (await adoptCandidate(revision, commit.tree.sha, requirements)) ??
      (await verify(revision, revision, { main: revision }, requirements));
  } catch (error) {
    if (error.failedCheck) {
      integration.save(
        "main-verification-failed",
        failedIntegration(
          integration.state,
          revision,
          `${error.failedCheck}: ${error.message}`,
        ),
      );
    } else {
      integration.save(
        "main-verification-unavailable",
        unavailableIntegration(
          integration.state,
          revision,
          commit.tree.sha,
          error.message,
        ),
      );
      error.integrationUnavailable = true;
    }
    throw error;
  }
  if ((await mainRef()) !== revision)
    throw new Error(
      "Main changed during verification; inspect the new revision",
    );
  integration.save(
    "main-verified",
    verifiedIntegration(integration.state, revision, commit.tree.sha, result),
  );
  return { ...result, requirements };
}
function releaseIO() {
  return {
    ledger,
    main: mainRef,
    async live() {
      const response = await fetch(
        `${production}/build-info.json?verify=${Date.now()}`,
        { cache: "no-store" },
      );
      if (!response.ok)
        throw new Error(
          "Production metadata unavailable; no deployment attempted",
        );
      return response.json();
    },
    async archived(sha) {
      const file = await api(
        `${repoPath}/contents/releases.json?ref=game-history`,
      );
      return JSON.parse(Buffer.from(file.content, "base64")).some(
        (r) => r.revision === sha,
      );
    },
    async verify(sha) {
      if (sha === (await mainRef())) return verifyMain(sha);
      // Reconcile an already-started release after main advanced. Its exact
      // snapshot/requirements remain mandatory; it cannot mark new main healthy.
      const requirements = await commitRequirements(sha);
      const result = await verify(sha, sha, { main: sha }, requirements);
      return { ...result, requirements };
    },
    async deploy(result) {
      clean(result.work);
      if (digestBuild(result.work) !== result.buildDigest)
        throw new Error("Verified build changed");
      if (
        hash(readFileSync(resolve(ROOT, "wrangler.jsonc"))) !==
        hash(readFileSync(resolve(result.work, "wrangler.jsonc")))
      )
        throw new Error(
          "Synchronize the reviewed publishing configuration before deployment",
        );
      deploymentManifest(result.work, result.main);
      wrangler([
        "deploy",
        "--assets",
        resolve(result.work, "apps/web/dist"),
        "--message",
        `Locally verified ${result.main}`,
        "--no-autoconfig",
      ]);
    },
    // Confirm the existing deployment API is readable before beginning a release.
    // No upload, retry, credential or target change is part of this preflight.
    preflight: currentVersion,
    version: currentVersion,
    async verifyLive(sha, result) {
      run(process.execPath, [
        resolve(ROOT, "scripts/verify-deployment.mjs"),
        production,
        sha,
        result.work,
      ]);
      // Browser bytes, both native journeys and actual capture share two fresh contexts.
      container(
        result.work,
        `node scripts/maintainer/verify-browser-deployment.mjs ${production} ${sha} /work output/production-readiness --journey`,
        "bridge",
      );
    },
    async capture(sha, result) {
      const capture = JSON.parse(
        readArtifact(
          result.work,
          "output/production-capture/capture.json",
          65536,
        ),
      );
      const image = readArtifact(
        result.work,
        "output/production-capture/game.jpg",
      );
      if (
        capture.revision !== sha ||
        capture.productionUrl !== new URL(production).href ||
        capture.source !== "verified-hosted-journey" ||
        capture.imageSha256 !== hash(image)
      )
        throw new Error(
          "Verified hosted capture is missing or changed; repair the pinned release",
        );
    },
    async archive(result) {
      run(
        process.execPath,
        [
          resolve(ROOT, "scripts/publish-game-history.mjs"),
          resolve(result.work, "output/production-capture"),
        ],
        {
          env: {
            ...personalEnvironment(process.env, token),
            GITHUB_REPOSITORY: REPOSITORY,
          },
        },
      );
    },
    async rollback(target) {
      wrangler([
        "rollback",
        target.versionId,
        "--yes",
        "--message",
        `Recover verified ${target.revision}`,
      ]);
      run(process.execPath, [
        resolve(ROOT, "scripts/verify-deployment.mjs"),
        production,
        target.revision,
      ]);
    },
  };
}
async function publish(preview = false) {
  await ensureHistoryProtection(api, repoPath, true);
  if (!preview) {
    console.log(
      JSON.stringify(
        await publishRelease(releaseIO(), {
          recovery: args.includes("--recovery"),
        }),
      ),
    );
    return;
  }
  const checked = await checkedPr();
  checkedControlReview(checked);
  const result = checked.result;
  clean(result.work);
  if (digestBuild(result.work) !== result.buildDigest)
    throw new Error("Verified preview changed");
  deploymentManifest(result.work, checked.pr.merge_commit_sha);
  wrangler([
    "versions",
    "upload",
    "--assets",
    resolve(result.work, "apps/web/dist"),
    "--message",
    `Locally verified ${checked.pr.merge_commit_sha}`,
    "--preview-alias",
    `pr-${number}`,
  ]);
  run(process.execPath, [
    resolve(ROOT, "scripts/verify-deployment.mjs"),
    `https://pr-${number}-branch-and-conquer.david-kalmanson.workers.dev`,
    checked.pr.merge_commit_sha,
  ]);
}
async function cleanup() {
  const pinned = new Set(
    [
      await mainRef(),
      ledger.state.lastGood?.revision,
      ledger.state.previousGood?.revision,
      ledger.state.attempt?.revision,
      ledger.state.attempt?.previousGood?.revision,
      ledger.state.rollback?.revision,
      integration.state.current?.revision,
      integration.state.current?.candidateEvidence?.merge,
      integration.state.current?.evidenceOrigin?.merge,
    ].filter(Boolean),
  );
  for (let page = 1; ; page++) {
    const prs = await api(
      `${repoPath}/pulls?state=open&base=main&per_page=100&page=${page}`,
    );
    for (const pr of prs)
      if (pr.merge_commit_sha) pinned.add(pr.merge_commit_sha);
    if (prs.length < 100) break;
  }
  for (const revision of [...pinned]) {
    const result = load(
      resolve(storagePath(STATE, "runs"), revision, "result.json"),
    );
    if (/^[a-f0-9]{40}$/.test(result?.evidenceOrigin?.merge ?? ""))
      pinned.add(result.evidenceOrigin.merge);
  }
  const ids = docker(["ps", "--format", "{{.ID}}"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const activeSources = ids
    ? docker(["inspect", "--format", "{{json .Mounts}}", ...ids.split(/\s+/)], {
        stdio: ["ignore", "pipe", "pipe"],
      })
        .split("\n")
        .flatMap((line) => JSON.parse(line).map((m) => m.Source))
    : [];
  const report = pruneSnapshots(storagePath(STATE, "runs"), {
    pinned: [...pinned],
    activeSources,
    dryRun: !args.includes("--apply"),
  });
  save(resolve(STATE, "cleanup-last.json"), {
    ...report,
    completedAt: new Date().toISOString(),
  });
  console.log(JSON.stringify(report, null, 2));
}

const lock = resolve(STATE, "command.lock");
if (existsSync(lock)) {
  const owner = load(resolve(lock, "owner.json"));
  let alive = true;
  try {
    process.kill(owner?.pid, 0);
  } catch {
    alive = false;
  }
  if (alive)
    throw new Error("Another maintainer command is running; wait for it");
  rmSync(lock, { recursive: true });
}
mkdirSync(lock);
save(resolve(lock, "owner.json"), {
  pid: process.pid,
  startedAt: new Date().toISOString(),
});
try {
  ledger = new ReleaseLedger(STATE);
  integration = new IntegrationLedger(STATE);
  if (action === "scan" || action === "queue-plan") {
    const queue = [];
    for (let page = 1; ; page++) {
      const prs = await api(
        `${repoPath}/pulls?state=open&base=main&per_page=100&page=${page}`,
      );
      for (const pr of prs) {
        const previous = load(resolve(STATE, `reviewed-${pr.number}.json`));
        queue.push({
          number: pr.number,
          title: pr.title,
          author: pr.user.login,
          draft: pr.draft,
          head: pr.head.sha,
          base: pr.base.sha,
          updatedAt: pr.updated_at,
          createdAt: pr.created_at,
          needsAttention:
            !previous ||
            previous.head !== pr.head.sha ||
            previous.base !== pr.base.sha ||
            previous.updatedAt !== pr.updated_at,
          url: pr.html_url,
        });
      }
      if (prs.length < 100) break;
    }
    if (action === "queue-plan") {
      const path = resolve(STATE, "cycle-state.json");
      const state = load(path) ?? {};
      const plan = planQueue(
        queue,
        state.queuePlanning,
        state.queueHandoffs,
        new Date().toISOString(),
      );
      save(path + ".tmp", { ...state, queuePlanning: plan });
      renameSync(path + ".tmp", path);
      console.log(JSON.stringify(plan, null, 2));
    } else console.log(JSON.stringify({ queue }, null, 2));
  } else if (action === "inspect") {
    const { pr } = await candidate(api, number);
    const files = await filesFor(api, number);
    console.log(
      JSON.stringify(
        {
          pr: pr.number,
          head: pr.head.sha,
          base: pr.base.sha,
          requirements: requirementsFor(files),
          files: files.map((file) => ({
            filename: file.filename,
            previous_filename: file.previous_filename,
            status: file.status,
          })),
        },
        null,
        2,
      ),
    );
  } else if (action === "test-pr") {
    const { pr, result } = await checkedPr();
    console.log(
      JSON.stringify({
        pr: pr.number,
        passed: result.passed,
        merge: result.merge,
        evidence: resolve(result.dir, "result.json"),
        fullMatch: result.fullMatch,
      }),
    );
  } else if (action === "review-controls") {
    const checked = await checkedPr();
    const file = option("--review-file");
    const review = file ? readFileSync(resolve(file), "utf8").trim() : "";
    if (
      review.length < 160 ||
      !["Changes", "Verification", "Authority"].every((section) =>
        review.includes(section),
      )
    )
      throw new Error(
        "Control review must explain Changes, Verification, and Authority within the existing project",
      );
    if (
      checked.requirements.suspicious.length &&
      !review.includes("Suspicious")
    )
      throw new Error(
        "Control review must explain every suspicious-code finding in a Suspicious section",
      );
    const recovery = args.includes("--recovery");
    if (
      recovery &&
      integration.state.current?.status !== "failed" &&
      ledger.state.mode !== "frozen" &&
      (!ledger.state.attempt || ledger.state.attempt.phase === "complete")
    )
      throw new Error("A recovery review requires a pending release problem");
    const proof = {
      head: checked.pr.head.sha,
      base: checked.pr.base.sha,
      merge: checked.pr.merge_commit_sha,
      tree: checked.tree,
      requirementsDigest: requirementsDigest(checked.requirements),
      reviewDigest: hash(review),
      reviewedAt: new Date().toISOString(),
      authority: "existing-project-maintenance",
      purpose: recovery ? "recovery" : "maintenance",
    };
    save(resolve(checked.result.dir, "control-review.json"), proof);
    console.log(
      "Additional control review recorded for this exact verified candidate; no extra owner approval is needed for authorized maintenance",
    );
  } else if (action === "attest") {
    const checked = await checkedPr();
    const { pr, result, tree, requirements } = checked;
    const controlReview = checkedControlReview(checked);
    const reviewIndex = flags.indexOf("--review-file");
    const review =
      reviewIndex >= 0
        ? readFileSync(resolve(flags[reviewIndex + 1]), "utf8").trim()
        : "";
    if (review.length < 80)
      throw new Error("Provide a substantive review using --review-file");
    if (pr.user.id !== MAINTAINER_ID) await checkOwnerReview(pr);
    const existing = matchingReceipt(
      pr,
      tree,
      await commentsFor(api, number),
      requirements,
    );
    // Fresh verification of an unchanged head (for example after retention)
    // needs a new immutable receipt when its evidence identity changed.
    if (
      !existing ||
      ["buildDigest", "logDigest", "harnessDigest", "completedAt"].some(
        (key) => existing.receipt[key] !== result[key],
      )
    ) {
      const { dir, work, passed, imageId, ...receipt } = result;
      void dir;
      void work;
      void passed;
      await api(`${repoPath}/issues/${number}/comments`, "POST", {
        body: `${MARKER}\n\nFull verification ran locally in disposable Docker containers (${imageId}).\n\n${review}\n\n\`\`\`json\n${JSON.stringify({ ...receipt, reviewed: true, ...(controlReview ? { controlReview } : {}) }, null, 2)}\n\`\`\``,
      });
    }
    await saveReviewed(number);
    console.log("Maintainer receipt recorded; wait for GitHub's validate gate");
  } else if (action === "note-review") {
    await saveReviewed(number);
    console.log("Recorded review progress without approving or attesting");
  } else if (action === "retry-gate") {
    const { pr, tree } = await candidate(api, number);
    if (
      !matchingReceipt(
        pr,
        tree,
        await commentsFor(api, number),
        requirementsFor(await filesFor(api, number)),
      )
    )
      throw new Error("A retry cannot substitute for current local evidence");
    await api(
      `${repoPath}/actions/workflows/local-verification.yml/dispatches`,
      "POST",
      { ref: "main", inputs: { pull_request: String(pr.number) } },
    );
    console.log(
      "Requested a fresh metadata check of the existing receipt; no tests were waived",
    );
  } else if (action === "update-branch") {
    const { pr } = await branchUpdateCandidate(api, number);
    await api(`${repoPath}/pulls/${number}/update-branch`, "PUT", {
      expected_head_sha: pr.head.sha,
    });
    console.log(
      "Requested a normal merge of current main into the PR branch. Fetch and review its new head before testing or approval.",
    );
  } else if (action === "review") {
    if (!/^[1-9][0-9]*$/.test(number ?? ""))
      throw new Error("Invalid PR number");
    const pr = await api(`${repoPath}/pulls/${number}`);
    const head = flags[flags.indexOf("--head") + 1];
    const event = flags[flags.indexOf("--event") + 1];
    const file = flags[flags.indexOf("--review-file") + 1];
    if (
      !flags.includes("--head") ||
      head !== pr.head.sha ||
      pr.state !== "open"
    )
      throw new Error("Review must identify the current open PR head");
    if (
      !flags.includes("--event") ||
      !["APPROVE", "REQUEST_CHANGES", "COMMENT"].includes(event) ||
      !flags.includes("--review-file")
    )
      throw new Error("Specify a review event and review file");
    if (pr.user.id === MAINTAINER_ID)
      throw new Error(
        "Do not review maintainer-authored maintenance using another identity",
      );
    const body = readFileSync(resolve(file), "utf8").trim();
    if (body.length < 80)
      throw new Error("Review must explain substantive findings");
    if (event === "APPROVE") {
      const checked = await checkedPr();
      if (checked.pr.head.sha !== head)
        throw new Error("Head changed; review its new diff before approving");
      checkedControlReview(checked);
    }
    await api(`${repoPath}/pulls/${number}/reviews`, "POST", {
      commit_id: head,
      event,
      body,
    });
    await saveReviewed(number);
    console.log(`Submitted ${event} review on ${head} as oran-h`);
  } else if (action === "merge") {
    const recovery = args.includes("--recovery");
    assertMayMerge(
      ledger.state,
      recovery,
      integration.state.current?.status === "failed",
    );
    if (!ledger.state.lastGood)
      throw new Error(
        "Initialize the current known-good production baseline with publish-main before merging",
      );
    await ensureHistoryProtection(api, repoPath, true);
    const { pr, tree } = await candidate(api, number);
    if (!recovery) {
      await verifyMain(pr.base.sha);
      const base = await api(`${repoPath}/git/commits/${pr.base.sha}`);
      assertHealthyMain(integration.state, pr.base.sha, base.tree.sha);
    }
    const changedFiles = await filesFor(api, number);
    const requirements = requirementsFor(changedFiles);
    const matched = matchingReceipt(
      pr,
      tree,
      await commentsFor(api, number),
      requirements,
    );
    if (!matched) throw new Error("No valid current maintainer receipt");
    if (pr.user.id === MAINTAINER_ID) {
      if (
        !matchingControlReview(
          matched.receipt.controlReview,
          pr,
          tree,
          requirements,
        )
      )
        throw new Error(
          "Maintainer-authored work needs a separate recorded control review; never use another reviewer identity",
        );
      if (
        !maintenanceOnly(changedFiles) &&
        !(recovery && matched.receipt.controlReview.purpose === "recovery")
      )
        throw new Error(
          "Maintainer-authored unattended work must be maintenance or verified release recovery",
        );
    } else await checkOwnerReview(pr);
    const compared = await api(
      `${repoPath}/compare/${pr.base.sha}...${pr.head.sha}`,
    );
    if (compared.behind_by)
      throw new Error(
        "Branch is behind main; required up-to-date checks must not be bypassed",
      );
    for (const sha of [pr.head.sha, pr.merge_commit_sha]) {
      const checks = await api(
        `${repoPath}/commits/${sha}/check-runs?check_name=validate&filter=latest`,
      );
      if (
        !checks.check_runs.some(
          (c) =>
            c.name === "validate" &&
            c.app.id === 15368 &&
            c.conclusion === "success",
        )
      )
        throw new Error("Required GitHub verification gate has not passed");
    }
    if ((await mainRef()) !== pr.base.sha)
      throw new Error("Main advanced; retest against the new base");
    const testedResult = load(
      resolve(storagePath(STATE, "runs"), pr.merge_commit_sha, "result.json"),
    );
    if (
      !testedResult?.passed ||
      ["buildDigest", "logDigest", "harnessDigest"].some(
        (key) => testedResult[key] !== matched.receipt[key],
      )
    )
      throw new Error(
        "Merged candidate evidence unavailable; actual main requires fresh verification",
      );
    const merged = await api(`${repoPath}/pulls/${number}/merge`, "PUT", {
      sha: pr.head.sha,
      merge_method: "merge",
    });
    if (!merged.merged) throw new Error("GitHub declined the merge");
    const actual = await api(`${repoPath}/git/commits/${merged.sha}`);
    if (actual.tree.sha !== tree) {
      integration.save(
        "merged-tree-mismatch",
        failedIntegration(
          integration.state,
          merged.sha,
          "Merged tree differs from the reviewed and tested tree",
        ),
      );
      ledger.save(
        "merged-tree-mismatch",
        freezeRelease(
          ledger.state,
          merged.sha,
          "Merged tree differs from the reviewed and tested tree",
          true,
        ),
      );
      throw new Error(
        "Merged tree differs from tested tree; publication is frozen pending verified repair",
      );
    }
    integration.save(
      "merged-main-pending",
      pendingIntegration(integration.state, merged.sha, tree, {
        ...Object.fromEntries(
          [
            "pr",
            "head",
            "base",
            "merge",
            "tree",
            "buildDigest",
            "logDigest",
            "harnessDigest",
            "imageId",
            "requirementsDigest",
            "completedAt",
          ].map((key) => [key, matched.receipt[key]]),
        ),
        imageId: testedResult.imageId,
        receiptId: matched.comment.id,
      }),
    );
    console.log(`Merged verified PR #${number}: ${merged.sha}`);
  } else if (action === "release-status")
    console.log(JSON.stringify(ledger.state, null, 2));
  else if (action === "integration-status")
    console.log(JSON.stringify(integration.state, null, 2));
  else if (action === "verify-main") {
    const result = await verifyMain();
    console.log(
      JSON.stringify({
        revision: result.main,
        passed: result.passed,
        evidence: resolve(result.dir, "result.json"),
      }),
    );
  } else if (action === "protect-history") {
    await ensureHistoryProtection(api, repoPath, true);
    console.log(
      "History writes are limited to the personal publisher; deletion and force pushes are blocked",
    );
  } else if (action === "freeze") {
    const file = option("--reason-file");
    if (!file) throw new Error("Provide --reason-file explaining the freeze");
    ledger.save(
      "operator-freeze",
      freezeRelease(
        ledger.state,
        await mainRef(),
        readFileSync(resolve(file), "utf8").trim(),
      ),
    );
    console.log("Ordinary merges and publication are frozen");
  } else if (action === "resume") {
    const file = option("--reason-file");
    if (!file || readFileSync(resolve(file), "utf8").trim().length < 20)
      throw new Error("Provide a substantive --reason-file");
    const sha = await mainRef();
    const live = await releaseIO().live();
    if (
      ledger.state.quarantined.includes(sha) ||
      ledger.state.lastGood?.revision !== sha ||
      live.revision !== sha ||
      ledger.state.attempt?.phase !== "complete"
    )
      throw new Error(
        "A failed or quarantined main needs a new verified recovery release, not resume",
      );
    ledger.save("operator-resume", {
      ...ledger.state,
      mode: "active",
      freezeKind: null,
      reason: null,
      frozenAt: null,
    });
    console.log("Verified known-good release resumed");
  } else if (action === "rollback") {
    const file = option("--reason-file");
    if (!file) throw new Error("Provide --reason-file explaining the recovery");
    console.log(
      JSON.stringify(
        await rollbackRelease(releaseIO(), {
          reason: readFileSync(resolve(file), "utf8").trim(),
          revision: option("--revision"),
        }),
      ),
    );
  } else if (action === "storage-status") {
    console.log(
      JSON.stringify(
        { state: STATE, workspace: workspaceStorage(STATE) },
        null,
        2,
      ),
    );
  } else if (action === "cleanup") await cleanup();
  else if (action === "sync-main") {
    if (
      git(["branch", "--show-current"], ROOT) !== "main" ||
      git(["status", "--porcelain", "--untracked-files=no"], ROOT)
    )
      throw new Error(
        "Preserve the maintainer's active checkout; synchronization needs clean tracked files on main",
      );
    git(["fetch", "origin", "main"], ROOT, true);
    git(["merge", "--ff-only", "origin/main"], ROOT);
    console.log(
      "Trusted maintainer checkout advanced to reviewed main without discarding files",
    );
  } else if (action === "publish-main") await publish();
  else if (action === "preview") await publish(true);
  else
    throw new Error(
      "Usage: scan | queue-plan | test-pr N [--full-match] | review-controls N --review-file FILE [--recovery] | review N --head SHA --event EVENT --review-file FILE | attest N --review-file FILE | note-review N | update-branch N | retry-gate N | merge N [--recovery] | verify-main [--full-match] [--fresh] | integration-status | publish-main [--recovery] | release-status | storage-status | freeze --reason-file FILE | resume --reason-file FILE | rollback --reason-file FILE [--revision SHA] | protect-history | cleanup [--apply] | sync-main | preview N",
    );
} finally {
  rmSync(lock, { recursive: true, force: true });
}
