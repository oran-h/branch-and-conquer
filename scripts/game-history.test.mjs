import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { addCapture, galleryFiles } from "./game-history.mjs";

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
  const files = galleryFiles(entries, "dk8827/branch-and-conquer");
  assert.match(files.get("README.md"), /gallery-2.md/);
  assert.match(files.get("gallery-3.md"), /README.md/);
  const pages = [...files.entries()].filter(([path]) => path.endsWith(".md"));
  assert.equal(pages.length, 3);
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
