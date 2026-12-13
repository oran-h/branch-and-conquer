import assert from "node:assert/strict";
import { test } from "node:test";
import {
  JPEG_QUALITIES,
  MAX_CAPTURE_BYTES,
  jpegUnderBudget,
} from "./capture-budget.mjs";

// Fake encoder: size shrinks as quality drops, like a real JPEG encoder.
const encoder = (sizeAt) => async (quality) => new Uint8Array(sizeAt(quality));

test("keeps the first quality that fits, without lowering it further", async () => {
  const tried = [];
  const { quality, image } = await jpegUnderBudget(async (q) => {
    tried.push(q);
    return new Uint8Array(q === 78 ? 400_000 : 300_000);
  });
  assert.equal(quality, 70);
  assert.equal(image.length, 300_000);
  assert.deepEqual(tried, [78, 70]);
});

test("accepts an image exactly at the budget", async () => {
  const { quality } = await jpegUnderBudget(encoder(() => MAX_CAPTURE_BYTES));
  assert.equal(quality, JPEG_QUALITIES[0]);
});

test("fails closed when even the lowest quality is over budget", async () => {
  await assert.rejects(
    jpegUnderBudget(encoder(() => MAX_CAPTURE_BYTES + 1)),
    /even at JPEG quality 46/,
  );
});

test("never publishes an oversized image in place of an out-of-budget one", async () => {
  const sizes = [900_000, 800_000, 700_000, 600_000, 500_000];
  let calls = 0;
  await assert.rejects(
    jpegUnderBudget(async () => new Uint8Array(sizes[calls++])),
  );
  assert.equal(calls, JPEG_QUALITIES.length);
});
