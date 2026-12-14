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

export function buildVerifyCommands({ fullMatch = false } = {}) {
  const commands = [
    {
      name: "install",
      command: "pnpm",
      args: ["install", "--frozen-lockfile"],
      timeoutMs: 10 * 60 * 1000,
    },
    {
      name: "playwright-chromium",
      command: "pnpm",
      args: ["exec", "playwright", "install", "chromium"],
      timeoutMs: 5 * 60 * 1000,
    },
    {
      name: "check",
      command: "pnpm",
      args: ["check"],
      timeoutMs: 20 * 60 * 1000,
    },
    {
      name: "root-script-tests",
      command: "bash",
      args: ["-lc", "node --test scripts/*.test.mjs"],
      timeoutMs: 3 * 60 * 1000,
    },
    {
      name: "maintainer-tests",
      command: "bash",
      args: ["-lc", "node --test scripts/maintainer/*.test.mjs"],
      timeoutMs: 3 * 60 * 1000,
    },
    {
      name: "ci-script-tests",
      command: "bash",
      args: ["-lc", "node --test scripts/ci/*.test.mjs"],
      timeoutMs: 2 * 60 * 1000,
    },
    {
      name: "production-browser-tests",
      command: "pnpm",
      args: ["test:production"],
      timeoutMs: 12 * 60 * 1000,
    },
  ];
  if (fullMatch) {
    commands.push({
      name: "full-match-tests",
      command: "pnpm",
      args: ["test:match"],
      timeoutMs: 15 * 60 * 1000,
    });
  }
  return commands;
}
