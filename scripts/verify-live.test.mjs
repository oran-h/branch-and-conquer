import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  expectedAssetCacheControl,
  expectedRootSecurityHeaders,
  liveProblems,
} from "./verify-live.mjs";

const REVISION = "a".repeat(40);
const CACHE = "public, max-age=31536000, immutable";
const html = '<script type="module" src="/assets/index-BfMAc3Tc.js"></script>';

const good = {
  buildInfoText: JSON.stringify({ version: "1.0.0", revision: REVISION }),
  indexHtml: html,
  assetCacheControl: CACHE,
  expectedRevision: REVISION,
  expectedCacheControl: CACHE,
};

test("a live site serving the deployed commit with the cache policy passes", () => {
  assert.deepEqual(liveProblems(good), []);
});

test("rejects a site still serving the previous commit", () => {
  const problems = liveProblems({
    ...good,
    buildInfoText: JSON.stringify({ revision: "b".repeat(40) }),
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /does not match deployed commit/);
});

test("rejects build-info.json that is not JSON", () => {
  assert.deepEqual(liveProblems({ ...good, buildInfoText: "<html>" }), [
    "build-info.json is not valid JSON",
  ]);
});

test("rejects an index page without a hashed script", () => {
  const problems = liveProblems({ ...good, indexHtml: "<html></html>" });
  assert.deepEqual(problems, [
    "index.html does not reference a hashed index script",
  ]);
});

test("rejects a hashed script that lost the immutable cache policy", () => {
  const problems = liveProblems({ ...good, assetCacheControl: "no-cache" });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Cache-Control no-cache/);
});

test("rejects a hashed script with no Cache-Control header at all", () => {
  const problems = liveProblems({ ...good, assetCacheControl: null });
  assert.match(problems[0], /\(none\)/);
});

test("reads the /assets/(.*) Cache-Control policy regardless of rule order", () => {
  assert.equal(
    expectedAssetCacheControl({
      headers: [
        {
          source: "/(.*)",
          headers: [{ key: "X-Frame-Options", value: "DENY" }],
        },
        {
          source: "/assets/(.*)",
          headers: [{ key: "Cache-Control", value: CACHE }],
        },
      ],
    }),
    CACHE,
  );
});

test("expectedRootSecurityHeaders extracts all 8 security headers from vercel.json and liveProblems enforces them", () => {
  const vercelJson = JSON.parse(readFileSync("vercel.json", "utf8"));
  const expected = expectedRootSecurityHeaders(vercelJson);
  for (const key of [
    "content-security-policy",
    "x-content-type-options",
    "x-frame-options",
    "referrer-policy",
    "permissions-policy",
    "strict-transport-security",
    "cross-origin-opener-policy",
    "cross-origin-resource-policy",
  ]) {
    assert.ok(expected[key], `missing expected header ${key}`);
  }

  assert.deepEqual(
    liveProblems({
      ...good,
      rootHeaders: expected,
      expectedRootHeaders: expected,
    }),
    [],
  );

  const missingHsts = { ...expected, "strict-transport-security": null };
  const problems = liveProblems({
    ...good,
    rootHeaders: missingHsts,
    expectedRootHeaders: expected,
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /strict-transport-security \(none\)/);
});
