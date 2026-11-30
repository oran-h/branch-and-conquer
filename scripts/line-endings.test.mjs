import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";

// #815: Prettier expects LF, so text files must be checked out with LF on
// every OS, whatever the contributor's core.autocrlf. These read the
// repository's .gitattributes through git itself.

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8" }).trim().split("\n");

/** The value of one attribute for each path, e.g. "lf" or "unspecified". */
const attribute = (name, paths) =>
  git("check-attr", name, "--", ...paths).map((line) =>
    line.slice(line.lastIndexOf(": ") + 2),
  );

const TEXT = [
  "package.json",
  "pnpm-lock.yaml",
  "apps/web/index.html",
  "apps/web/src/main.ts",
  "apps/web/src/styles/dialogs.css",
  "docs/architecture.md",
  "scripts/game-history.mjs",
  ".github/workflows/local-verification.yml",
];

test("text files are checked out with LF on every OS", () => {
  assert.deepEqual(
    attribute("eol", TEXT),
    TEXT.map(() => "lf"),
  );
});

test("binary files are never converted", () => {
  const image = "apps/web/src/art/alpine-assets/gondola.png";
  const model = "tools/sprite-baker/models/anti-tank-drone.glb";
  // `ls-files --eol` reports how git classifies the stored content.
  for (const line of git("ls-files", "--eol", "--", image, model))
    assert.match(line, /^i\/-text\s/, line);
  assert.deepEqual(attribute("binary", [model]), ["set"]);
});

test("the glTF models keep their explicit no-conversion rule", () => {
  const model = "tools/sprite-baker/models/crystal-big.gltf";
  assert.deepEqual(attribute("text", [model]), ["unset"]);
});
