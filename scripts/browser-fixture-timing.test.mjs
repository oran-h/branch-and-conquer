import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
  new URL("./browser-fixture-timing.mjs", import.meta.url),
);

function run(report) {
  const dir = mkdtempSync(join(tmpdir(), "browser-timing-"));
  const file = join(dir, "report.json");
  try {
    if (report !== undefined) writeFileSync(file, report);
    return spawnSync(process.execPath, [script, file], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const attempt = (status, duration) => ({ status, duration });

test("ranks total attempt time while keeping projects and outcomes distinct", () => {
  const report = {
    suites: [
      {
        title: "movement.spec.ts",
        suites: [
          {
            title: "camera",
            specs: [
              {
                title: "pans on drag",
                file: "movement.spec.ts",
                line: 24,
                tests: [
                  {
                    projectName: "desktop",
                    status: "flaky",
                    results: [attempt("failed", 600), attempt("passed", 500)],
                  },
                  {
                    projectName: "large-desktop",
                    status: "expected",
                    results: [attempt("passed", 900)],
                  },
                  {
                    projectName: "unrun",
                    status: "skipped",
                    results: [],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    errors: [],
  };
  const result = run(JSON.stringify(report));
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trimEnd().split("\n");
  assert.deepEqual(lines.slice(1, 3), [
    "1100\tdesktop\tflaky\t1\tfailed → passed\tmovement.spec.ts:24\tcamera › pans on drag",
    "900\tlarge-desktop\texpected\t0\tpassed\tmovement.spec.ts:24\tcamera › pans on drag",
  ]);
  assert.match(lines[3], /^0\tunrun\tskipped\t0\tno attempts\t/);
});

test("surfaces report-level errors even when no cases started", () => {
  const result = run(
    JSON.stringify({ suites: [], errors: [{ message: "server failed" }] }),
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No test cases in report/);
  assert.match(result.stdout, /Report-level errors: 1/);
});

test("returns an error for missing files, invalid JSON and invalid report shapes", () => {
  for (const report of [
    undefined,
    "{invalid",
    "{}",
    '{"suites":[null]}',
    '{"suites":[{}]}',
  ]) {
    const result = run(report);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^Cannot summarize Playwright report:/);
  }
});
