import { readFileSync } from "node:fs";

const path = process.argv[2] ?? "output/playwright/development-report.json";

function* attempts(suite) {
  for (const child of suite.suites ?? []) yield* attempts(child);
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) {
      for (const result of test.results) {
        if (result.status === "skipped") continue;
        yield {
          duration: result.duration,
          viewport: test.projectName,
          outcome: result.status,
          name: `${spec.file}:${spec.line} › ${spec.title}`,
        };
      }
    }
  }
}

try {
  const report = JSON.parse(readFileSync(path, "utf8"));
  const slowest = [...attempts(report)].sort((a, b) => b.duration - a.duration);
  for (const { duration, viewport, outcome, name } of slowest.slice(0, 10)) {
    console.log(
      `${(duration / 1000).toFixed(1)}s\t${viewport}\t${outcome}\t${name}`,
    );
  }
} catch (error) {
  console.error(`Could not read ${path}: ${error.message}`);
  process.exitCode = 1;
}
