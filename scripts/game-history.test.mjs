import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addCapture,
  galleryFiles,
  historyPublication,
} from "./game-history.mjs";

const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const capture = {
  revision: "a".repeat(40),
  capturedAt: "2026-11-10T10:00:00Z",
  productionUrl: "https://branch-and-conquer.david-kalmanson.workers.dev/",
  imageSha256: createHash("sha256").update(image).digest("hex"),
};

test("archive refuses mismatched or preview evidence", () => {
  assert.throws(() => addCapture([], capture, Buffer.from("corrupt")));
  assert.throws(() =>
    addCapture(
      [],
      { ...capture, productionUrl: "https://preview.example/" },
      image,
    ),
  );
});

test("accepts captures from the live Vercel site and the legacy Cloudflare site", () => {
  const vercel = {
    ...capture,
    productionUrl: "https://branch-and-conquer.vercel.app/",
  };
  assert.equal(addCapture([], vercel, image).length, 1);
  assert.equal(addCapture([], capture, image).length, 1);
});

test("duplicate builds retain original evidence and new builds are ordered", () => {
  const first = addCapture([], capture, image);
  assert.equal(
    addCapture(first, { ...capture, capturedAt: "2026-11-11" }, image),
    first,
  );
  const next = addCapture(
    first,
    {
      ...capture,
      revision: "b".repeat(40),
      capturedAt: "2026-11-11T10:00:00Z",
    },
    image,
  );
  assert.deepEqual(
    next.map((entry) => entry.revision),
    ["b".repeat(40), "a".repeat(40)],
  );
});

test("all versions have reachable gallery pages and source/evidence links", () => {
  const entries = Array.from({ length: 45 }, (_, i) => ({
    ...capture,
    revision: i.toString(16).padStart(40, "0"),
  }));
  const files = galleryFiles(entries, "oran-h/branch-and-conquer");
  assert.match(files.get("README.md"), /gallery-2.md/);
  assert.match(files.get("gallery-3.md"), /README.md/);
  const pages = [...files.entries()].filter(([path]) => path.endsWith(".md"));
  assert.equal(pages.length, 3);
  assert.deepEqual(JSON.parse(files.get("vercel.json")), {
    git: { deploymentEnabled: { "game-history": false } },
  });
  for (const entry of entries) {
    const matches = pages.filter(([, text]) =>
      text.includes(`images/${entry.revision}.jpg`),
    );
    assert.equal(matches.length, 1);
    assert.ok(matches[0][1].includes(`captures/${entry.revision}.json`));
    assert.ok(matches[0][1].includes(`/commit/${entry.revision}`));
  }
  assert.throws(() => galleryFiles(entries, "another/repository"));
});

const repository = "oran-h/branch-and-conquer";
const newer = {
  ...capture,
  revision: "b".repeat(40),
  capturedAt: "2026-11-12T10:00:00Z",
};
const otherImage = Buffer.from([0xff, 0xd8, 1, 0xff, 0xd9]);
const otherHash = createHash("sha256").update(otherImage).digest("hex");

test("new verified captures publish matching latest image and provenance", async () => {
  const result = await historyPublication({
    entries: [capture],
    capture: { ...newer, imageSha256: otherHash },
    image: otherImage,
    repository,
    readRecordedImage: () => assert.fail("The supplied newest image is exact"),
  });
  assert.equal(result.added, true);
  assert.equal(result.latestRevision, newer.revision);
  assert.deepEqual(result.files.get("images/latest.jpg"), otherImage);
  assert.equal(
    JSON.parse(result.files.get("captures/latest.json")).imageSha256,
    otherHash,
  );
  assert.deepEqual(
    result.files.get(`images/${newer.revision}.jpg`),
    otherImage,
  );
  assert.equal(JSON.parse(result.files.get("releases.json")).length, 2);
});

test("duplicate backfill preserves original metadata and writes no history files", async () => {
  const result = await historyPublication({
    entries: [capture],
    capture: { ...capture, capturedAt: newer.capturedAt },
    image,
    repository,
    readRecordedImage: () => assert.fail("Original bytes are already supplied"),
  });
  assert.equal(result.added, false);
  assert.deepEqual(
    [...result.files.keys()],
    ["images/latest.jpg", "captures/latest.json"],
  );
  assert.deepEqual(
    JSON.parse(result.files.get("captures/latest.json")),
    capture,
  );
});

test("older capture retries cannot replace the newest archived screenshot", async () => {
  const calls = [];
  const latest = { ...newer, imageSha256: otherHash };
  const result = await historyPublication({
    entries: [latest, capture],
    capture,
    image,
    repository,
    readRecordedImage: async (revision) => {
      calls.push(revision);
      return otherImage;
    },
  });
  assert.deepEqual(calls, [newer.revision]);
  assert.equal(result.added, false);
  assert.deepEqual(result.files.get("images/latest.jpg"), otherImage);
  assert.deepEqual(
    JSON.parse(result.files.get("captures/latest.json")),
    latest,
  );
});

test("a changed duplicate image cannot rewrite original archived evidence", async () => {
  const result = await historyPublication({
    entries: [capture],
    capture: { ...capture, imageSha256: otherHash },
    image: otherImage,
    repository,
    readRecordedImage: async (revision) => {
      assert.equal(revision, capture.revision);
      return image;
    },
  });
  assert.deepEqual(result.files.get("images/latest.jpg"), image);
  assert.deepEqual(
    JSON.parse(result.files.get("captures/latest.json")),
    capture,
  );
});

test("corrupt archived alias sources and other repositories are refused", async () => {
  const options = {
    entries: [{ ...newer, imageSha256: otherHash }, capture],
    capture,
    image,
    repository,
    readRecordedImage: async () => image,
  };
  await assert.rejects(
    historyPublication(options),
    /Invalid production capture/,
  );
  await assert.rejects(
    historyPublication({ ...options, repository: "another/repository" }),
    /project repository/,
  );
});

test("a delayed new capture is archived without moving latest backward", async () => {
  const latest = { ...newer, imageSha256: otherHash };
  const delayed = {
    ...capture,
    revision: "c".repeat(40),
    capturedAt: "2026-11-11T10:00:00Z",
  };
  const result = await historyPublication({
    entries: [latest, capture],
    capture: delayed,
    image,
    repository,
    readRecordedImage: async (revision) => {
      assert.equal(revision, latest.revision);
      return otherImage;
    },
  });
  assert.equal(result.added, true);
  assert.equal(result.latestRevision, latest.revision);
  assert.deepEqual(result.files.get("images/latest.jpg"), otherImage);
  assert.deepEqual(result.files.get(`images/${delayed.revision}.jpg`), image);
  assert.deepEqual(
    JSON.parse(result.files.get("releases.json")).map(
      (entry) => entry.revision,
    ),
    [latest.revision, delayed.revision, capture.revision],
  );
});
