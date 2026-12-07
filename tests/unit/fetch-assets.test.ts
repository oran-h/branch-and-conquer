import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error Plain JS render-studio fetcher has no .d.ts
import * as fetcher from "../../tools/render-studio/fetch-assets.mjs";

const { fetchTextureAssets, resolveTextureEntry } = fetcher;

const rootDir = fileURLToPath(new URL("../../", import.meta.url));
const manifestPath = path.join(
  rootDir,
  "tools/render-studio/texture-sources.json",
);
const validSha = "a".repeat(64);
const validUrl =
  "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/test/test.jpg";

describe("render-studio texture fetcher validation", () => {
  it("accepts every entry in texture-sources.json inside the assets root", () => {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      files: Array<{ path: string; url: string; sha256: string }>;
    };
    const assetsRoot = path.join(rootDir, "tools/render-studio/assets");
    expect(manifest.files.length).toBeGreaterThan(0);
    for (const entry of manifest.files) {
      const resolved = resolveTextureEntry(entry, assetsRoot);
      expect(resolved.destination.startsWith(assetsRoot + path.sep)).toBe(true);
      expect(resolved.url).toBe(entry.url);
    }
  });

  it("rejects untrusted hosts, protocols, query params, bad hashes, and escaping paths", () => {
    const assetsRoot = path.join(rootDir, "tools/render-studio/assets");
    const base = { path: "mud/albedo.jpg", url: validUrl, sha256: validSha };

    for (const bad of [
      { ...base, path: "../escape.jpg" },
      { ...base, path: "/abs/path.jpg" },
      { ...base, path: "mud/nested/extra.jpg" },
      { ...base, url: "http://dl.polyhaven.org/file/ph-assets/a.jpg" },
      { ...base, url: "https://dl.polyhaven.org:8443/file/ph-assets/a.jpg" },
      { ...base, url: "https://evil.example/file/ph-assets/a.jpg" },
      { ...base, url: "https://dl.polyhaven.org/other/a.jpg" },
      { ...base, url: `${validUrl}?token=leak` },
      { ...base, sha256: "not-a-sha" },
    ]) {
      expect(() => resolveTextureEntry(bad, assetsRoot)).toThrow();
    }
  });

  it("writes verified bytes on checksum match and rejects mismatches without writing", async () => {
    const assetsRoot = mkdtempSync(path.join(tmpdir(), "bac-fetch-assets-"));
    try {
      const payload = Buffer.from("verified-jpeg-bytes");
      const sha256 = createHash("sha256").update(payload).digest("hex");
      const seenInit: Array<RequestInit | undefined> = [];

      await fetchTextureAssets({
        assetsRoot,
        manifest: {
          files: [{ path: "mud/albedo.jpg", url: validUrl, sha256 }],
        },
        fetchImpl: async (_url: string | URL, init?: RequestInit) => {
          seenInit.push(init);
          return new Response(payload, { status: 200 });
        },
        log: () => {},
      });

      expect(seenInit[0]?.redirect).toBe("error");
      expect(readFileSync(path.join(assetsRoot, "mud/albedo.jpg"))).toEqual(
        payload,
      );

      await expect(
        fetchTextureAssets({
          assetsRoot,
          manifest: {
            files: [
              { path: "mud/normal.jpg", url: validUrl, sha256: validSha },
            ],
          },
          fetchImpl: async () =>
            new Response(Buffer.from("wrong-bytes"), { status: 200 }),
          log: () => {},
        }),
      ).rejects.toThrow("Texture checksum mismatch: mud/normal.jpg");
      expect(existsSync(path.join(assetsRoot, "mud/normal.jpg"))).toBe(false);
    } finally {
      rmSync(assetsRoot, { recursive: true, force: true });
    }
  });
});
