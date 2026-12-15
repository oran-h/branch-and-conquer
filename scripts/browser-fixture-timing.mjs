import { readFileSync } from "node:fs";

function collect(suite, groups, rows) {
  if (typeof suite?.title !== "string") {
    throw new Error("Invalid Playwright suite.");
  }
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) {
      const { results } = test;
      let duration = 0;
      for (const attempt of results) {
        if (!Number.isFinite(attempt.duration) || attempt.duration < 0) {
          throw new Error("Invalid test attempt duration.");
        }
        duration += attempt.duration;
      }
      rows.push({
        duration,
        project: test.projectName || test.projectId || "(default)",
        outcome: test.status,
        retries: Math.max(0, results.length - 1),
        attempts:
          results.map((attempt) => attempt.status).join(" → ") || "no attempts",
        location: `${spec.file}:${spec.line}`,
        title: [...groups, spec.title].join(" › "),
      });
    }
  }
  for (const child of suite.suites ?? []) {
    collect(child, [...groups, child.title], rows);
  }
}

const oneLine = (value) => String(value).replace(/\p{Cc}/gu, " ");

function summarize(report) {
  if (!Array.isArray(report?.suites)) {
    throw new Error("Expected a Playwright JSON report with a suites array.");
  }
  const rows = [];
  for (const suite of report.suites) collect(suite, [], rows);
  rows.sort((a, b) => b.duration - a.duration);

  if (rows.length) {
    console.log(
      "Total ms\tProject\tOutcome\tRetries\tAttempt results\tLocation\tCase",
    );
    for (const row of rows) {
      console.log(Object.values(row).map(oneLine).join("\t"));
    }
  } else {
    console.log("No test cases in report.");
  }
  if (report.errors?.length) {
    console.log(
      `Report-level errors: ${report.errors.length}. See the input report for details.`,
    );
  }
}

if (process.argv.length !== 3) {
  console.error(
    "Usage: node scripts/browser-fixture-timing.mjs <playwright-report.json>",
  );
  process.exitCode = 1;
} else {
  try {
    summarize(JSON.parse(readFileSync(process.argv[2], "utf8")));
  } catch (error) {
    console.error(
      `Cannot summarize Playwright report: ${oneLine(error.message)}`,
    );
    process.exitCode = 1;
  }
}
