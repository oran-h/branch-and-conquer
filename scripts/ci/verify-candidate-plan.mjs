import { assertPrNumber, assertRepository, assertSha } from "./github.mjs";

export const PLAYWRIGHT_VERSION_PATTERN = /^[\^~]?\d+\.\d+\.\d+$/;

export function validateVerifyInputs({
  repository,
  prNumber,
  expectedMergeSha,
  expectedTreeSha,
  fullMatch = false,
}) {
  return {
    repository: assertRepository(repository),
    prNumber: assertPrNumber(prNumber),
    expectedMergeSha: assertSha(expectedMergeSha, "expected merge SHA"),
    expectedTreeSha: assertSha(expectedTreeSha, "expected tree SHA"),
    fullMatch: fullMatch === true || fullMatch === "true",
  };
}

export function validatePlaywrightVersion(versionRange) {
  if (
    typeof versionRange !== "string" ||
    !PLAYWRIGHT_VERSION_PATTERN.test(versionRange.trim())
  ) {
    throw new Error(
      `Invalid @playwright/test version range: ${String(versionRange)}`,
    );
  }
  return versionRange.trim().replace(/^[\^~]/, "");
}

export function resolvePlaywrightVersion({ lockfileText = "", versionRange }) {
  if (typeof lockfileText === "string" && lockfileText) {
    const match = lockfileText.match(
      /['"]?@playwright\/test['"]?:\s*\r?\n\s+specifier:[^\r\n]+\r?\n\s+version:\s*(\d+\.\d+\.\d+)/,
    );
    if (match?.[1]) {
      return validatePlaywrightVersion(match[1]);
    }
  }
  return validatePlaywrightVersion(versionRange);
}

export function buildUntrustedEnv({ homeDir, pathEnv }) {
  if (typeof homeDir !== "string" || !homeDir.startsWith("/")) {
    throw new Error(`Invalid homeDir: ${String(homeDir)}`);
  }
  if (typeof pathEnv !== "string" || !pathEnv.trim()) {
    throw new Error("PATH is required for untrusted environment");
  }
  return {
    HOME: homeDir,
    PATH: pathEnv,
    CI: "true",
    LANG: "C.UTF-8",
    COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
    FORCE_COLOR: "0",
  };
}

/**
 * Builds the `sudo` argument vector to execute `command` as `untrustedUser`.
 * When `isolateNetwork` is true, creates a fresh Linux network namespace
 * (`unshare --net`) with only `127.0.0.1` (`lo`) enabled and zero external
 * interfaces/routes before dropping privileges irreversibly via `runuser` (#1046).
 */
export function buildUntrustedSudoArgs({
  untrustedUser,
  env,
  cwd,
  command,
  args = [],
  isolateNetwork = false,
}) {
  if (
    typeof untrustedUser !== "string" ||
    !/^[a-z_][a-z0-9_-]*$/.test(untrustedUser)
  ) {
    throw new Error(`Invalid untrustedUser: ${String(untrustedUser)}`);
  }
  if (typeof cwd !== "string" || !cwd.startsWith("/")) {
    throw new Error(`Invalid cwd: ${String(cwd)}`);
  }
  if (typeof command !== "string" || !command.trim()) {
    throw new Error("command is required");
  }
  const envEntries = Object.entries(env).map(([k, v]) => `${k}=${v}`);
  const innerExec = [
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
  ];
  if (!isolateNetwork) {
    return ["-n", "runuser", "-u", untrustedUser, "--", ...innerExec];
  }
  return [
    "-n",
    "unshare",
    "--net",
    "--",
    "bash",
    "-c",
    'PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" && ip link set dev lo up && exec runuser -u "$1" -- "${@:2}"',
    "_",
    untrustedUser,
    ...innerExec,
  ];
}

export function buildVerifyCommands({ fullMatch = false } = {}) {
  const commands = [
    {
      name: "install",
      command: "pnpm",
      args: ["install", "--frozen-lockfile"],
      timeoutMs: 10 * 60 * 1000,
      isolateNetwork: false,
    },
    {
      name: "playwright-chromium",
      command: "pnpm",
      args: ["exec", "playwright", "install", "chromium"],
      timeoutMs: 5 * 60 * 1000,
      isolateNetwork: false,
    },
    {
      name: "check",
      command: "pnpm",
      args: ["check"],
      timeoutMs: 20 * 60 * 1000,
      isolateNetwork: true,
    },
    {
      name: "root-script-tests",
      command: "bash",
      args: ["-lc", "node --test scripts/*.test.mjs"],
      timeoutMs: 3 * 60 * 1000,
      isolateNetwork: true,
    },
    {
      name: "maintainer-tests",
      command: "bash",
      args: ["-lc", "node --test scripts/maintainer/*.test.mjs"],
      timeoutMs: 3 * 60 * 1000,
      isolateNetwork: true,
    },
    {
      name: "ci-script-tests",
      command: "bash",
      args: ["-lc", "node --test scripts/ci/*.test.mjs"],
      timeoutMs: 2 * 60 * 1000,
      isolateNetwork: true,
    },
    {
      name: "production-browser-tests",
      command: "pnpm",
      args: ["test:production"],
      timeoutMs: 12 * 60 * 1000,
      isolateNetwork: true,
    },
  ];
  if (fullMatch) {
    commands.push({
      name: "full-match-tests",
      command: "pnpm",
      args: ["test:match"],
      timeoutMs: 15 * 60 * 1000,
      isolateNetwork: true,
    });
  }
  return commands;
}
