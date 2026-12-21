import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { resolvePlaywrightVersion } from "./verify-candidate-plan.mjs";

export function readPlaywrightVersion(rootDir = process.cwd()) {
  const pkg = JSON.parse(
    readFileSync(resolve(rootDir, "package.json"), "utf8"),
  );
  const lockPath = resolve(rootDir, "pnpm-lock.yaml");
  const lockfileText = existsSync(lockPath)
    ? readFileSync(lockPath, "utf8")
    : "";
  return resolvePlaywrightVersion({
    lockfileText,
    versionRange: pkg.devDependencies?.["@playwright/test"],
  });
}

function main() {
  const version = readPlaywrightVersion(process.cwd());
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`, "utf8");
  }
  console.log(version);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
