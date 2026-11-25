import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { equivalentBuilds } from "./build-equivalence.mjs";

const candidate = "a".repeat(40),
  main = "b".repeat(40);
function fixture(t, revision, name) {
  const work = mkdtempSync(join(tmpdir(), "bac-equivalence-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const dist = join(work, "apps/web/dist");
  mkdirSync(join(dist, "assets"), { recursive: true });
  writeFileSync(
    join(dist, "index.html"),
    `<script src="/assets/index-${name}.js"></script>`,
  );
  writeFileSync(
    join(dist, "assets", `index-${name}.js`),
    `const revision="${revision}";const code=1;`,
  );
  writeFileSync(
    join(dist, "build-info.json"),
    JSON.stringify({ revision, version: "0.1.0" }),
  );
  writeFileSync(join(dist, "sprite.png"), Buffer.from([1, 2, 3]));
  return { work, dist, script: join(dist, "assets", `index-${name}.js`) };
}
test("only revision stamps and Vite names may differ", (t) => {
  const a = fixture(t, candidate, "12345678"),
    b = fixture(t, main, "abcdefgh");
  assert.equal(equivalentBuilds(a.work, candidate, b.work, main).files, 4);
  writeFileSync(b.script, `const revision="${main}";const code=2;`);
  assert.throws(
    () => equivalentBuilds(a.work, candidate, b.work, main),
    /differs/,
  );
});
test("asset edits, extra output, metadata edits and symlinks cannot inherit tests", (t) => {
  const a = fixture(t, candidate, "12345678");
  for (const mutate of [
    (b) => writeFileSync(join(b.dist, "sprite.png"), Buffer.from([1, 2, 4])),
    (b) => writeFileSync(join(b.dist, "extra.txt"), "extra"),
    (b) =>
      writeFileSync(
        join(b.dist, "build-info.json"),
        JSON.stringify({ revision: main, version: "different" }),
      ),
    (b) => symlinkSync(b.script, join(b.dist, "linked.js")),
  ]) {
    const b = fixture(t, main, "abcdefgh");
    mutate(b);
    assert.throws(() => equivalentBuilds(a.work, candidate, b.work, main));
  }
});
