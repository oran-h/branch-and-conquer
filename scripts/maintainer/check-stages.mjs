import { spawnSync } from "node:child_process";
import { constants } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const stages = ["typecheck", "lint", "format:check", "test", "build"];

// Use the CLI that launched this package script, including on Windows where
// spawning a pnpm.cmd shim directly is not portable. No shell interpolation.
function executeStage(stage) {
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error("Run this runner through pnpm check.");
  return spawnSync(process.execPath, [cli, stage], { stdio: "inherit" });
}

export function runCheckStages({
  execute = executeStage,
  now = () => performance.now(),
  report = (record) => console.log("BAC_CHECK_STAGE " + JSON.stringify(record)),
} = {}) {
  for (const stage of stages) {
    const started = now();
    let result;
    try {
      result = execute(stage);
    } catch (error) {
      result = { status: null, error };
    }
    const exitCode = result.error
      ? 1
      : Number.isInteger(result.status)
        ? result.status
        : result.signal
          ? 128 + (constants.signals[result.signal] ?? 0)
          : 1;
    report({
      command: "pnpm " + stage,
      seconds: Math.max(0, now() - started) / 1000,
      exitCode,
      ...(result.signal ? { signal: result.signal } : {}),
      ...(result.error
        ? { launchError: result.error.code ?? "launch-failed" }
        : {}),
    });
    if (exitCode !== 0) return exitCode;
  }
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  process.exitCode = runCheckStages();
}
