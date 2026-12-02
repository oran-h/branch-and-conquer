import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  rmSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  deploymentManifest,
  waitForDeploymentAssets,
} from "./deployed-assets.mjs";

const revision = "a".repeat(40);
function fixture(t) {
  const work = mkdtempSync(join(tmpdir(), "bac-deployment-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const dist = join(work, "apps/web/dist");
  mkdirSync(join(dist, "assets"), { recursive: true });
  const files = new Map([
    ["/", '<script src="/assets/current.js"></script>'],
    ["/build-info.json", JSON.stringify({ revision })],
    ["/assets/current.js", "current verified code"],
  ]);
  for (const [path, body] of files)
    writeFileSync(
      join(dist, path === "/" ? "index.html" : path.slice(1)),
      body,
    );
  return { work, dist, files, manifest: deploymentManifest(work, revision) };
}
const options = (fetcher, attempts = 2) => ({
  fetcher,
  attempts,
  pauseMs: 0,
  wait: async () => {},
});

test("plain entry page, metadata and assets must match, without cache-busting", async (t) => {
  const f = fixture(t),
    urls = [];
  await waitForDeploymentAssets(
    "https://game.example/",
    f.manifest,
    options(async (url) => {
      urls.push(url.href);
      assert.equal(url.search, "");
      return new Response(f.files.get(url.pathname));
    }),
  );
  assert.equal(urls.length, f.files.size * 2);
  assert.ok(urls.includes("https://game.example/"));
  assert.ok(urls.includes("https://game.example/build-info.json"));
});

for (const [name, path, body, status] of [
  [
    "old HTML with otherwise current assets",
    "/",
    '<script src="/assets/old.js"></script>',
    200,
  ],
  [
    "stale plain metadata",
    "/build-info.json",
    JSON.stringify({ revision: "b".repeat(40) }),
    200,
  ],
  ["missing JavaScript", "/assets/current.js", "", 404],
  [
    "wrong JavaScript bytes",
    "/assets/current.js",
    "different verified cod",
    200,
  ],
  ["oversized asset", "/assets/current.js", "x".repeat(100), 200],
])
  test(name + " cannot pass preflight", async (t) => {
    const f = fixture(t);
    await assert.rejects(
      waitForDeploymentAssets(
        "https://game.example/",
        f.manifest,
        options(
          async (url) =>
            new Response(
              url.pathname === path ? body : f.files.get(url.pathname),
              { status: url.pathname === path ? status : 200 },
            ),
        ),
      ),
      /did not converge/,
    );
  });

test("convergence is bounded and requires consecutive complete observations", async (t) => {
  const f = fixture(t);
  let round = 0,
    waits = 0;
  const changes = [false, true, false, true, true];
  await waitForDeploymentAssets("https://game.example/", f.manifest, {
    ...options(
      async (url) =>
        new Response(
          url.pathname === "/" && !changes[round]
            ? "old"
            : f.files.get(url.pathname),
        ),
      5,
    ),
    wait: async () => {
      round++;
      waits++;
    },
  });
  assert.equal(waits, 4);
  let calls = 0;
  await assert.rejects(
    waitForDeploymentAssets(
      "https://game.example/",
      f.manifest,
      options(async () => {
        calls++;
        throw new Error("network unavailable");
      }, 3),
    ),
    /did not converge/,
  );
  assert.equal(calls, f.files.size * 3);
});

test("manifest refuses a wrong revision, escaped assets and a symlinked build", (t) => {
  const f = fixture(t);
  assert.throws(
    () => deploymentManifest(f.work, "b".repeat(40)),
    /revision mismatch/,
  );
  symlinkSync(join(f.work, "private"), join(f.dist, "assets/link.js"));
  assert.throws(() => deploymentManifest(f.work, revision), /symlinks/);
  rmSync(join(f.dist, "assets/link.js"));
  rmSync(f.dist, { recursive: true });
  mkdirSync(join(f.work, "outside"));
  symlinkSync(join(f.work, "outside"), f.dist, "dir");
  assert.throws(
    () => deploymentManifest(f.work, revision),
    /regular directory/,
  );
});

const cacheMetadata =
  "# Scoped static-asset cache policy\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n";
function cachedFixture(t) {
  const f = fixture(t),
    old = "/assets/current.js",
    hashed = "/assets/current-A1b2C3d4.js";
  renameSync(join(f.dist, old.slice(1)), join(f.dist, hashed.slice(1)));
  f.files.set(hashed, f.files.get(old));
  f.files.delete(old);
  f.files.set("/", `<script src="${hashed}"></script>`);
  writeFileSync(join(f.dist, "index.html"), f.files.get("/"));
  writeFileSync(join(f.dist, "_headers"), cacheMetadata);
  return { ...f, manifest: deploymentManifest(f.work, revision) };
}
const cacheFor = (path) =>
  path.startsWith("/assets/")
    ? "immutable, max-age=31536000, public"
    : "must-revalidate, public, max-age=0";

test("provider metadata is consumed while every public byte and scoped cache header is verified", async (t) => {
  const f = cachedFixture(t),
    urls = [];
  assert.equal(f.manifest.length, f.files.size);
  assert(!f.manifest.some((entry) => entry.path === "/_headers"));
  await waitForDeploymentAssets(
    "https://game.example/",
    f.manifest,
    options(async (url) => {
      urls.push(url.pathname);
      return new Response(f.files.get(url.pathname), {
        headers: { "cache-control": cacheFor(url.pathname) },
      });
    }),
  );
  assert.equal(urls.length, f.files.size * 2);
});

for (const [name, path, cache, wrongBody] of [
  [
    "asset policy not applied",
    "/assets/current-A1b2C3d4.js",
    "public, max-age=0, must-revalidate",
    false,
  ],
  [
    "HTML accidentally immutable",
    "/",
    "public, max-age=31536000, immutable",
    false,
  ],
  [
    "revision metadata accidentally immutable",
    "/build-info.json",
    "public, max-age=31536000, immutable",
    false,
  ],
  [
    "correct headers cannot conceal wrong bytes",
    "/assets/current-A1b2C3d4.js",
    "public, max-age=31536000, immutable",
    true,
  ],
])
  test(name + " fails deployed verification", async (t) => {
    const f = cachedFixture(t);
    await assert.rejects(
      waitForDeploymentAssets(
        "https://game.example/",
        f.manifest,
        options(
          async (url) =>
            new Response(
              wrongBody && url.pathname === path
                ? "wrong verified code"
                : f.files.get(url.pathname),
              {
                headers: {
                  "cache-control":
                    url.pathname === path ? cache : cacheFor(url.pathname),
                },
              },
            ),
        ),
      ),
      /did not converge/,
    );
  });

test("unsupported metadata and unhashed immutable assets fail before publication", (t) => {
  const f = cachedFixture(t);
  for (const text of [
    cacheMetadata.replace("/assets/*", "/*"),
    cacheMetadata + "  X-Extra: not reviewed\n",
    cacheMetadata.replace("  Cache-Control", "Cache-Control"),
    cacheMetadata.replace("31536000", "0"),
  ]) {
    writeFileSync(join(f.dist, "_headers"), text);
    assert.throws(
      () => deploymentManifest(f.work, revision),
      /Unsupported static _headers/,
    );
  }
  writeFileSync(join(f.dist, "_headers"), cacheMetadata);
  writeFileSync(join(f.dist, "assets/unhashed.png"), "unhashed");
  assert.throws(
    () => deploymentManifest(f.work, revision),
    /fingerprinted asset names/,
  );
});
