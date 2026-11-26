import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  browserAssetFailure,
  bootstrapDeliveryFailures,
  hostedCapture,
  bootstrapVerdict,
  waitForBrowserDeployment,
} from "./browser-deployment.mjs";
import { addCapture } from "../game-history.mjs";
const body = Buffer.from("verified code"),
  base = "https://game.example/";
const manifest = [
  {
    path: "/assets/current.js",
    bytes: body.length,
    digest: createHash("sha256").update(body).digest("hex"),
  },
];
const good = { passed: true, retryable: false, failures: [], startReady: true };
const asset = {
  passed: false,
  retryable: true,
  failures: [{ kind: "asset", reason: "404" }],
  startReady: false,
};
const options = { pauseMs: 0, wait: async () => {} };

test("browser bootstrap checks actual ordinary asset status and bytes", () => {
  assert.equal(
    browserAssetFailure(base + "assets/current.js", 200, body, base, manifest),
    null,
  );
  for (const [url, status, bytes] of [
    [base + "assets/current.js", 404, Buffer.alloc(0)],
    [base + "assets/current.js", 200, Buffer.from("wrong")],
  ])
    assert.equal(
      browserAssetFailure(url, status, bytes, base, manifest).kind,
      "asset",
    );
  for (const url of [base + "assets/current.js?v=1", base + "assets/old.js"])
    assert.equal(
      browserAssetFailure(url, 200, body, base, manifest).kind,
      "runtime",
    );
  assert.equal(
    browserAssetFailure(
      "https://elsewhere.example/current.js",
      200,
      body,
      base,
      manifest,
    ).kind,
    "runtime",
  );
});
test("exact delivered code runtime failure is not a retry; missing code is", () => {
  assert.equal(
    bootstrapVerdict({ failures: [], pageErrors: ["boom"], startReady: true })
      .retryable,
    false,
  );
  assert.equal(
    bootstrapVerdict({ failures: [], pageErrors: [], startReady: false })
      .retryable,
    false,
  );
  assert.equal(
    bootstrapVerdict({
      failures: asset.failures,
      pageErrors: ["invalid delivered module"],
      startReady: false,
    }).retryable,
    true,
  );
  assert.equal(
    bootstrapVerdict({
      failures: [...asset.failures, { kind: "runtime", reason: "external" }],
      pageErrors: [],
      startReady: false,
    }).retryable,
    false,
  );
});
test("two consecutive browser observations are mandatory", async () => {
  let calls = 0;
  assert.equal(
    (
      await waitForBrowserDeployment(async () => {
        calls++;
        return good;
      }, options)
    ).length,
    2,
  );
  assert.equal(calls, 2);
});

test("an old entry's direct hashed bootstrap references remain bounded delivery failures", async () => {
  const oldJs = base + "assets/index-BrUjG6S-.js",
    oldCss = base + "assets/index-CaQ8xE3i.css",
    staleEntry = {
      kind: "asset",
      url: base,
      reason: "Browser bytes differ from verified build",
    },
    failures = [
      staleEntry,
      { kind: "runtime", url: oldJs, reason: "Unexpected bootstrap asset URL" },
      { kind: "runtime", url: oldCss, reason: "net::ERR_ABORTED" },
      {
        kind: "runtime",
        url: oldJs,
        reason: "Document references an unexpected bootstrap URL",
      },
    ],
    before = structuredClone(failures),
    verdict = bootstrapVerdict({
      failures: bootstrapDeliveryFailures(failures, base, [oldJs, oldCss]),
      pageErrors: [],
      startReady: true,
    });
  assert.equal(verdict.passed, false);
  assert.equal(verdict.retryable, true);
  assert.deepEqual(failures, before, "Original classifications are retained");
  assert.equal(verdict.failures[2].reason, "net::ERR_ABORTED");
  assert.equal(verdict.failures[2].originalKind, "runtime");
  assert.equal(
    verdict.failures[2].deliveryContext,
    "byte-mismatched-entry-reference",
  );
  const recorded = [];
  await waitForBrowserDeployment(
    async (attempt) => (attempt === 1 ? verdict : good),
    { ...options, record: async (row) => recorded.push(row) },
  );
  assert.deepEqual(
    recorded.map((row) => row.passed),
    [false, true, true],
  );
});

test("verified HTML and unrelated mismatches cannot excuse unknown bootstrap code", () => {
  const url = base + "assets/index-BrUjG6S-.js",
    unexpected = {
      kind: "runtime",
      url,
      reason: "Unexpected bootstrap asset URL",
    };
  for (const failures of [
    [unexpected],
    [
      { kind: "asset", url: base + "build-info.json", reason: "wrong bytes" },
      unexpected,
    ],
    [{ kind: "asset", url: base, reason: "Bootstrap HTTP 404" }, unexpected],
  ])
    assert.equal(
      bootstrapVerdict({
        failures: bootstrapDeliveryFailures(failures, base, [url]),
        pageErrors: [],
        startReady: true,
      }).retryable,
      false,
    );
});

test("stale HTML does not excuse external, queried, nonentry or undeclared requests", () => {
  const staleEntry = {
    kind: "asset",
    url: base,
    reason: "Browser bytes differ from verified build",
  };
  for (const [url, required] of [
    ["https://elsewhere.example/assets/index-BrUjG6S-.js", true],
    [base + "assets/index-BrUjG6S-.js?v=1", true],
    [base + "assets/index-BrUjG6S-.js#other", true],
    [base + "assets/old.js", true],
    [base + "assets/index-BrUjG6S-.js", false],
  ]) {
    const failures = bootstrapDeliveryFailures(
      [staleEntry, { kind: "runtime", url, reason: "unexpected" }],
      base,
      required ? [url] : [],
    );
    const verdict = bootstrapVerdict({
      failures,
      pageErrors: [],
      startReady: true,
    });
    assert.equal(verdict.retryable, false);
  }
});
test("transient asset errors reset the complete-observation streak and remain recorded", async () => {
  const sequence = [asset, good, asset, good, good],
    recorded = [];
  const result = await waitForBrowserDeployment(
    async (attempt) => sequence[attempt - 1],
    { ...options, record: async (row) => recorded.push(row) },
  );
  assert.equal(result.length, 5);
  assert.deepEqual(
    recorded.map((row) => row.passed),
    [false, true, false, true, true],
  );
});
test("persistent missing/mismatched assets exhaust a fixed bound", async () => {
  const recorded = [];
  await assert.rejects(
    waitForBrowserDeployment(async () => asset, {
      ...options,
      attempts: 3,
      record: async (row) => recorded.push(row),
    }),
    /did not converge/,
  );
  assert.equal(recorded.length, 3);
});
test("runtime/readiness failures and evidence-write failures stop immediately", async () => {
  let calls = 0;
  await assert.rejects(
    waitForBrowserDeployment(async () => {
      calls++;
      return {
        passed: false,
        retryable: false,
        failures: [{ kind: "runtime" }],
      };
    }, options),
    /not a convergence retry/,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    waitForBrowserDeployment(async () => good, {
      ...options,
      record: async () => {
        throw new Error("disk unavailable");
      },
    }),
    /disk unavailable/,
  );
});
test("invalid retry options and contradictory observations cannot pass", async () => {
  for (const attempts of [0, 1, 13, 2.5])
    await assert.rejects(
      waitForBrowserDeployment(async () => good, { ...options, attempts }),
      /Invalid bounded/,
    );
  await assert.rejects(
    waitForBrowserDeployment(
      async () => ({ passed: true, retryable: true }),
      options,
    ),
    /Invalid browser/,
  );
});

test("combined-session capture metadata satisfies the real production-gallery contract", () => {
  const image = Buffer.from([0xff, 0xd8, 0x00]);
  const capture = hostedCapture({
    revision: "a".repeat(40),
    version: "0.1.0",
    baseUrl: "https://branch-and-conquer.david-kalmanson.workers.dev",
    viewport: { width: 1920, height: 1080 },
    image,
  });
  assert.equal(addCapture([], capture, image).length, 1);
  assert.equal(capture.source, "verified-hosted-journey");
});
