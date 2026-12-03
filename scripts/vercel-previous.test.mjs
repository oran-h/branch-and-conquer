import assert from "node:assert/strict";
import { test } from "node:test";
import { previousProductionUrl } from "./vercel-previous.mjs";

// Fixtures use bare host names, as `vercel list --json` reports them; the
// function adds the scheme.
const STAGED = "bac-new.vercel.app";
const LIVE = "bac-live.vercel.app";
const secure = (host) => `https://${host}`;

test("returns the newest READY production deployment that is not the staged one", () => {
  const listing = [
    { url: STAGED, target: "production", readyState: "READY" },
    { url: LIVE, target: "production", readyState: "READY" },
  ];
  assert.equal(previousProductionUrl(listing, STAGED), secure(LIVE));
});

test("matches the staged deployment whether or not it carries a scheme", () => {
  const listing = [
    { url: STAGED, target: "production", readyState: "READY" },
    { url: LIVE, target: "production", readyState: "READY" },
  ];
  assert.equal(previousProductionUrl(listing, secure(STAGED)), secure(LIVE));
});

test("accepts the object form with a deployments array", () => {
  const listing = { deployments: [{ url: LIVE, state: "READY" }] };
  assert.equal(previousProductionUrl(listing, STAGED), secure(LIVE));
});

test("skips preview deployments and deployments that are not READY", () => {
  const listing = [
    { url: "bac-preview.vercel.app", target: "preview", readyState: "READY" },
    { url: "bac-broken.vercel.app", target: "production", readyState: "ERROR" },
    { url: LIVE, target: "production", readyState: "READY" },
  ];
  assert.equal(previousProductionUrl(listing, STAGED), secure(LIVE));
});

test("fails closed when there is no previous production deployment", () => {
  const listing = [{ url: STAGED, target: "production", readyState: "READY" }];
  assert.throws(
    () => previousProductionUrl(listing, STAGED),
    /refusing to promote/,
  );
});

test("fails closed on an unrecognised listing shape", () => {
  assert.throws(
    () => previousProductionUrl({ error: "no" }, STAGED),
    /Unrecognised/,
  );
});
