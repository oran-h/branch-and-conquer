import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

/**
 * Long-lived caching for content-hashed assets (#809). Cloudflare Workers
 * static assets apply `apps/web/public/_headers`, which Vite copies into the
 * build output unchanged.
 */
const publicDir = fileURLToPath(
  new URL("../../apps/web/public/", import.meta.url),
);

/** `_headers` rules: a path pattern followed by indented `Name: value` lines. */
function rules(text: string): Map<string, Map<string, string>> {
  const parsed = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = new Map();
      parsed.set(line.trim(), current);
      continue;
    }
    const at = line.indexOf(":");
    expect(current, `header outside a rule: ${line}`).not.toBeNull();
    current!.set(
      line.slice(0, at).trim().toLowerCase(),
      line.slice(at + 1).trim(),
    );
  }
  return parsed;
}

test("only the content-hashed /assets/ files are cached long-term", () => {
  const parsed = rules(readFileSync(`${publicDir}_headers`, "utf8"));
  // Exactly one rule, so index.html, build-info.json and the unhashed public
  // files keep the default revalidating headers and new builds are seen.
  expect([...parsed.keys()]).toEqual(["/assets/*"]);
  const cache = parsed.get("/assets/*")!.get("cache-control") ?? "";
  expect(cache.split(/,\s*/).sort()).toEqual(
    ["immutable", "max-age=31536000", "public"].sort(),
  );
});

test("nothing unhashed can land under /assets/", () => {
  // Files in public/ are copied as they are; a public/assets/ folder would put
  // unhashed names under the immutable rule.
  expect(existsSync(`${publicDir}assets`)).toBe(false);
  // Vite's default output names carry a content hash; an override in the web
  // app's config could drop it.
  const config = readFileSync(
    fileURLToPath(new URL("../../apps/web/vite.config.ts", import.meta.url)),
    "utf8",
  );
  for (const option of ["assetFileNames", "entryFileNames", "chunkFileNames"])
    expect(config).not.toContain(option);
});
