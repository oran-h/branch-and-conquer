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
} from "node:fs";
import { resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  personalClient,
  repoPath,
  candidate,
  commentsFor,
  personalEnvironment,
} from "./github.mjs";
import {
  REPOSITORY,
  MAINTAINER_ID,
  MARKER,
  REQUIRED,
  matchingReceipt,
} from "./receipt.mjs";
import { instructorChanges } from "./policy.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const STATE = resolve(ROOT, "output/maintainer");
const DOCKER = "/Users/dk/.docker/bin/docker";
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
const [action, number, ...flags] = process.argv.slice(2);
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
  if (result.status !== 0)
    throw new Error(`${command} failed (${result.status})`);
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
  return run(
    DOCKER,
    ["--config", dockerConfig, "--host", SOCKET, ...args],
    options,
  );
}
function digestBuild(work) {
  const root = resolve(work, "apps/web/dist");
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
    "--cpus=2",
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
  const mirror = resolve(STATE, "mirror.git");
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
  const dir = resolve(STATE, "runs", sha);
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
async function verify(sha, ref, metadata) {
  const { dir, work } = prepare(sha, ref);
  const resultPath = resolve(dir, "result.json");
  const cached = load(resultPath);
  const fullMatch = flags.includes("--full-match");
  const harnessDigest = hash(
    Buffer.concat(
      ["run.mjs", "github.mjs", "receipt.mjs", "policy.mjs", "Dockerfile"].map(
        (name) => readFileSync(resolve(ROOT, "scripts/maintainer", name)),
      ),
    ),
  );
  const imageId = docker(["image", "inspect", IMAGE, "--format", "{{.Id}}"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (
    cached?.passed &&
    cached.imageId === imageId &&
    cached.harnessDigest === harnessDigest &&
    REQUIRED.every((command) =>
      cached.checks?.some(
        (check) => check.command === command && check.exitCode === 0,
      ),
    ) &&
    existsSync(resolve(dir, "checks.log")) &&
    cached.logDigest === hash(readFileSync(resolve(dir, "checks.log"))) &&
    (!fullMatch || cached.fullMatch)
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
    ...metadata,
    imageId,
    harnessDigest,
    fullMatch,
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
      container(work, command, "none", fd);
      result.checks.push({
        command,
        exitCode: 0,
        seconds: Math.round((Date.now() - started) / 1000),
      });
    }
    clean(work);
    const build = JSON.parse(
      readFileSync(resolve(work, "apps/web/dist/build-info.json"), "utf8"),
    );
    if (build.revision !== sha)
      throw new Error("Build does not identify tested revision");
    result.buildDigest = digestBuild(work);
    result.completedAt = new Date().toISOString();
    result.passed = true;
  } finally {
    closeSync(fd);
    result.logDigest = hash(readFileSync(logPath));
    save(resultPath, result);
    console.log(`Evidence: ${resultPath}`);
  }
  return { ...result, dir, work };
}
async function checkedPr() {
  const current = await candidate(api, number);
  const { pr, tree } = current;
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
  );
  const fresh = await candidate(api, number);
  if (
    fresh.pr.head.sha !== pr.head.sha ||
    fresh.pr.base.sha !== pr.base.sha ||
    fresh.pr.merge_commit_sha !== pr.merge_commit_sha
  )
    throw new Error("PR changed while testing; evidence is stale");
  return { ...fresh, result };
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
      'query($n:Int!){repository(owner:"dk8827",name:"branch-and-conquer"){pullRequest(number:$n){reviewDecision reviewThreads(first:100){nodes{isResolved} pageInfo{hasNextPage}}}}}',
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
async function publish(preview = false) {
  let checked;
  if (preview) checked = await checkedPr();
  const sha = preview ? checked.pr.merge_commit_sha : await mainRef();
  const production = "https://branch-and-conquer.david-kalmanson.workers.dev";
  const live = await fetch(
    `${production}/build-info.json?verify=${Date.now()}`,
    { cache: "no-store" },
  )
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (!preview && live?.revision === sha) {
    const index = await api(
      `${repoPath}/contents/releases.json?ref=game-history`,
    );
    if (
      JSON.parse(Buffer.from(index.content, "base64")).some(
        (r) => r.revision === sha,
      )
    ) {
      console.log(`Production and gallery already current at ${sha}`);
      return;
    }
  }
  const result = preview
    ? checked.result
    : await verify(sha, "refs/heads/main", { main: sha });
  if (!preview && (await mainRef()) !== sha)
    throw new Error("Main changed before publishing");
  clean(result.work);
  if (digestBuild(result.work) !== result.buildDigest)
    throw new Error("Verified build changed");
  const tools = resolve(STATE, "tools");
  mkdirSync(tools, { recursive: true });
  const common = ["--yes", "wrangler@4.159.0", preview ? "versions" : "deploy"];
  if (preview) common.push("upload");
  const args = [
    ...common,
    "--config",
    resolve(ROOT, "wrangler.jsonc"),
    "--assets",
    resolve(result.work, "apps/web/dist"),
    "--message",
    `Locally verified ${sha}`,
  ];
  if (preview) args.push("--preview-alias", `pr-${number}`);
  else args.push("--no-autoconfig");
  if (preview || live?.revision !== sha)
    run("npx", args, {
      cwd: tools,
      env: {
        ...personalEnvironment(process.env),
        CLOUDFLARE_ACCOUNT_ID: "c15ce659bfc8573f3523e537ae533b52",
        NPM_CONFIG_CACHE: resolve(STATE, "npm-cache"),
      },
    });
  const url = preview
    ? `https://pr-${number}-branch-and-conquer.david-kalmanson.workers.dev`
    : production;
  run(process.execPath, [
    resolve(ROOT, "scripts/verify-deployment.mjs"),
    url,
    sha,
  ]);
  if (!preview) {
    console.log(
      "Capturing the actual production revision in an isolated browser",
    );
    container(
      result.work,
      `node scripts/capture-production.mjs ${production} ${sha} output/production-capture`,
      "bridge",
    );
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
  }
  console.log(`Verified ${url} at ${sha}`);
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
  if (action === "scan") {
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
    console.log(JSON.stringify({ queue }, null, 2));
  } else if (action === "test-pr") {
    const { pr, result } = await checkedPr();
    console.log(
      JSON.stringify({
        pr: pr.number,
        passed: result.passed,
        merge: result.merge,
        evidence: resolve(result.dir, "result.json"),
      }),
    );
  } else if (action === "attest") {
    const { pr, result, tree } = await checkedPr();
    const reviewIndex = flags.indexOf("--review-file");
    const review =
      reviewIndex >= 0
        ? readFileSync(resolve(flags[reviewIndex + 1]), "utf8").trim()
        : "";
    if (review.length < 80)
      throw new Error("Provide a substantive review using --review-file");
    if (pr.user.id !== MAINTAINER_ID) await checkOwnerReview(pr);
    const existing = matchingReceipt(pr, tree, await commentsFor(api, number));
    if (!existing) {
      const { dir, work, passed, imageId, ...receipt } = result;
      void dir;
      void work;
      void passed;
      await api(`${repoPath}/issues/${number}/comments`, "POST", {
        body: `${MARKER}\n\nFull verification ran locally in disposable Docker containers (${imageId}).\n\n${review}\n\n\`\`\`json\n${JSON.stringify({ ...receipt, reviewed: true }, null, 2)}\n\`\`\``,
      });
    }
    await saveReviewed(number);
    console.log("Maintainer receipt recorded; wait for GitHub's validate gate");
  } else if (action === "note-review") {
    await saveReviewed(number);
    console.log("Recorded review progress without approving or attesting");
  } else if (action === "retry-gate") {
    const { pr, tree } = await candidate(api, number);
    if (!matchingReceipt(pr, tree, await commentsFor(api, number)))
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
    const { pr } = await candidate(api, number);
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
        "Do not review instructor-authored maintenance using another identity",
      );
    const body = readFileSync(resolve(file), "utf8").trim();
    if (body.length < 80)
      throw new Error("Review must explain substantive findings");
    if (event === "APPROVE" && (await checkedPr()).pr.head.sha !== head)
      throw new Error("Head changed; review its new diff before approving");
    await api(`${repoPath}/pulls/${number}/reviews`, "POST", {
      commit_id: head,
      event,
      body,
    });
    await saveReviewed(number);
    console.log(`Submitted ${event} review on ${head} as dk8827`);
  } else if (action === "merge") {
    const { pr, tree } = await candidate(api, number);
    const changedFiles = [];
    for (let page = 1; ; page++) {
      const files = await api(
        `${repoPath}/pulls/${number}/files?per_page=100&page=${page}`,
      );
      changedFiles.push(...files);
      if (files.length < 100) break;
    }
    const protectedFiles = instructorChanges(changedFiles);
    if (protectedFiles.length)
      throw new Error(
        `Instructor review required for maintainer controls: ${protectedFiles.join(", ")}`,
      );
    if (pr.user.id === MAINTAINER_ID)
      throw new Error(
        "Instructor-authored maintenance needs an explicit manual merge",
      );
    const matched = matchingReceipt(pr, tree, await commentsFor(api, number));
    if (!matched) throw new Error("No valid current maintainer receipt");
    await checkOwnerReview(pr);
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
    const merged = await api(`${repoPath}/pulls/${number}/merge`, "PUT", {
      sha: pr.head.sha,
      merge_method: "merge",
    });
    if (!merged.merged) throw new Error("GitHub declined the merge");
    const actual = await api(`${repoPath}/git/commits/${merged.sha}`);
    if (actual.tree.sha !== tree)
      throw new Error(
        "Merged tree differs from tested tree; stop and investigate before publishing",
      );
    console.log(`Merged verified PR #${number}: ${merged.sha}`);
  } else if (action === "publish-main") await publish();
  else if (action === "preview") await publish(true);
  else
    throw new Error(
      "Usage: node scripts/maintainer/run.mjs scan | test-pr N [--full-match] | review N --head SHA --event APPROVE|REQUEST_CHANGES|COMMENT --review-file path | attest N --review-file path | note-review N | update-branch N | retry-gate N | merge N | publish-main | preview N",
    );
} finally {
  rmSync(lock, { recursive: true, force: true });
}
