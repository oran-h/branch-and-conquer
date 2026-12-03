import assert from "node:assert/strict";
import { test } from "node:test";
import { previousProductionUrl } from "./vercel-previous.mjs";

const STAGED = "https://branch-and-conquer-new.vercel.app";
const LIVE = "https://branch-and-conquer-live.vercel.app";

test("returns the newest READY production deployment that is not the staged one", () => {
  const listing = [
    {
      url: "branch-and-conquer-new.vercel.app",
      target: "production",
      readyState: "READY",
    },
    {
      url: "branch-and-conquer-live.vercel.app",
      target: "production",
      readyState: "READY",
    },
  ];
  assert.equal(previousProductionUrl(listing, STAGED), LIVE);
});

test("accepts the object form with a deployments array", () => {
  const listing = {
    deployments: [
      { url: "branch-and-conquer-live.vercel.app", state: "READY" },
    ],
  };
  assert.equal(previousProductionUrl(listing, STAGED), LIVE);
});

test("skips preview deployments and deployments that are not READY", () => {
  const listing = [
    {
      url: "branch-and-conquer-preview.vercel.app",
      target: "preview",
      readyState: "READY",
    },
    {
      url: "branch-and-conquer-broken.vercel.app",
      target: "production",
      readyState: "ERROR",
    },
    {
      url: "branch-and-conquer-live.vercel.app",
      target: "production",
      readyState: "READY",
    },
  ];
  assert.equal(previousProductionUrl(listing, STAGED), LIVE);
});

test("fails closed when there is no previous production deployment", () => {
  const listing = [
    {
      url: "branch-and-conquer-new.vercel.app",
      target: "production",
      readyState: "READY",
    },
  ];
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
