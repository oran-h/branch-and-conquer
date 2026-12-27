import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { expectedRootSecurityHeaders } from "../verify-live.mjs";
import {
  buildStaticHeadersFile,
  prepareStaticDrBundle,
  vercelSourceToStaticHeadersPath,
} from "./static-dr.mjs";

const SAMPLE_SHA = "c".repeat(40);
const REAL_VERCEL_JSON = JSON.parse(
  readFileSync(resolve("vercel.json"), "utf8"),
);

test("vercelSourceToStaticHeadersPath converts supported vercel.json sources and rejects unsafe patterns", () => {
  assert.equal(vercelSourceToStaticHeadersPath("/(.*)"), "/*");
  assert.equal(vercelSourceToStaticHeadersPath("/assets/(.*)"), "/assets/*");
  assert.equal(
    vercelSourceToStaticHeadersPath("/build-info.json"),
    "/build-info.json",
  );
  assert.throws(() => vercelSourceToStaticHeadersPath("assets/(.*)"));
  assert.throws(() => vercelSourceToStaticHeadersPath("/assets/(a|b)/(.*)"));
  assert.throws(() => vercelSourceToStaticHeadersPath("/(.*)\nX-Evil: 1"));
});

test("buildStaticHeadersFile preserves all 8 root security headers and immutable assets cache from real vercel.json", () => {
  const rendered = buildStaticHeadersFile(REAL_VERCEL_JSON);
  assert.match(
    rendered,
    /^\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable$/m,
  );
  assert.match(rendered, /^\/\*$/m);

  const rootHeaders = expectedRootSecurityHeaders(REAL_VERCEL_JSON);
  assert.equal(Object.keys(rootHeaders).length, 8);
  for (const [key, value] of Object.entries(rootHeaders)) {
    const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(rendered, new RegExp(`^  ${key}: ${escapedValue}$`, "mi"));
  }

  assert.throws(
    () =>
      buildStaticHeadersFile({
        ...REAL_VERCEL_JSON,
        headers: [
          ...REAL_VERCEL_JSON.headers,
          {
            source: "/(.*)",
            headers: [{ key: "X-Test", value: "ok\r\nX-Injected: bad" }],
          },
        ],
      }),
    /newline-injected/,
  );
});

test("prepareStaticDrBundle stages _headers in isolated directory while keeping dist clean and rejecting overlap or revision mismatch", () => {
  const root = mkdtempSync(join(tmpdir(), "bac-static-dr-"));
  try {
    const distDir = join(root, "dist");
    const outDir = join(root, "cf-pages-out");
    mkdirSync(join(distDir, "assets"), { recursive: true });
    writeFileSync(
      join(distDir, "index.html"),
      '<!doctype html><script type="module" src="/assets/index-abc.js"></script>',
    );
    writeFileSync(join(distDir, "assets", "index-abc.js"), "console.log(1);");
    writeFileSync(
      join(distDir, "build-info.json"),
      JSON.stringify({ revision: SAMPLE_SHA }),
    );

    // Reject overlapping output directory (same, child, or ancestor) so dist is never polluted or deleted
    for (const badOut of [distDir, join(distDir, "sub"), root]) {
      assert.throws(
        () =>
          prepareStaticDrBundle({
            distDir,
            outDir: badOut,
            expectedRevision: SAMPLE_SHA,
            vercelJson: REAL_VERCEL_JSON,
          }),
        /separate from source dist/,
      );
    }

    // Reject mismatched commit SHA
    assert.throws(
      () =>
        prepareStaticDrBundle({
          distDir,
          outDir,
          expectedRevision: "d".repeat(40),
          vercelJson: REAL_VERCEL_JSON,
        }),
      /Build revision mismatch/,
    );

    const res = prepareStaticDrBundle({
      distDir,
      outDir,
      expectedRevision: SAMPLE_SHA,
      vercelJson: REAL_VERCEL_JSON,
    });
    assert.equal(res.copiedFiles, 3);
    assert.equal(existsSync(join(distDir, "_headers")), false);
    assert.equal(existsSync(join(outDir, "_headers")), true);
    assert.equal(existsSync(join(outDir, "assets", "index-abc.js")), true);

    // Reject symlinks if platform allows creating one
    const symPath = join(distDir, "evil-link");
    let createdSymlink = false;
    try {
      symlinkSync(join(distDir, "index.html"), symPath);
      createdSymlink = true;
    } catch {
      createdSymlink = false;
    }
    if (createdSymlink) {
      assert.throws(
        () =>
          prepareStaticDrBundle({
            distDir,
            outDir,
            expectedRevision: SAMPLE_SHA,
            vercelJson: REAL_VERCEL_JSON,
          }),
        /Symlinks are forbidden/,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
