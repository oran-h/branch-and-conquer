import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

/**
 * Long-lived caching for content-hashed assets (#809). Vercel applies the
 * cache-header rules declared in root `vercel.json`.
 */
const rootDir = fileURLToPath(new URL("../../", import.meta.url));
const publicDir = `${rootDir}apps/web/public/`;

test("only the content-hashed /assets/ files are cached long-term", () => {
  const vercelJson = JSON.parse(
    readFileSync(`${rootDir}vercel.json`, "utf8"),
  ) as {
    headers?: Array<{
      source?: string;
      headers?: Array<{ key?: string; value?: string }>;
    }>;
  };
  const rules = vercelJson.headers ?? [];
  expect(rules.map((rule) => rule.source)).toEqual(["/assets/(.*)"]);
  const cacheHeader = (rules[0]?.headers ?? []).find(
    (header) => header.key?.toLowerCase() === "cache-control",
  );
  expect((cacheHeader?.value ?? "").split(/,\s*/).sort()).toEqual(
    ["immutable", "max-age=31536000", "public"].sort(),
  );
  expect(existsSync(`${publicDir}_headers`)).toBe(false);
});

test("nothing unhashed can land under /assets/", () => {
  // Files in public/ are copied as they are; a public/assets/ folder would put
  // unhashed names under the immutable rule.
  expect(existsSync(`${publicDir}assets`)).toBe(false);
  // Vite's default output names carry a content hash; an override in the web
  // app's config could drop it.
  const config = readFileSync(`${rootDir}apps/web/vite.config.ts`, "utf8");
  for (const option of ["assetFileNames", "entryFileNames", "chunkFileNames"])
    expect(config).not.toContain(option);
});
