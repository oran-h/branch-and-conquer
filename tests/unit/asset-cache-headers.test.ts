import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

/**
 * Long-lived caching for content-hashed assets (#809) and global security
 * headers in root `vercel.json`.
 */
const rootDir = fileURLToPath(new URL("../../", import.meta.url));
const publicDir = `${rootDir}apps/web/public/`;

type HeaderRule = {
  source?: string;
  headers?: Array<{ key?: string; value?: string }>;
};

function readVercelRules(): HeaderRule[] {
  const vercelJson = JSON.parse(
    readFileSync(`${rootDir}vercel.json`, "utf8"),
  ) as {
    headers?: HeaderRule[];
  };
  return vercelJson.headers ?? [];
}

test("only the content-hashed /assets/ files are cached long-term", () => {
  const rules = readVercelRules();
  const cacheRules = rules.filter((rule) =>
    (rule.headers ?? []).some(
      (header) => header.key?.toLowerCase() === "cache-control",
    ),
  );
  expect(cacheRules.map((rule) => rule.source)).toEqual(["/assets/(.*)"]);
  const cacheHeader = (cacheRules[0]?.headers ?? []).find(
    (header) => header.key?.toLowerCase() === "cache-control",
  );
  expect((cacheHeader?.value ?? "").split(/,\s*/).sort()).toEqual(
    ["immutable", "max-age=31536000", "public"].sort(),
  );
  expect(existsSync(`${publicDir}_headers`)).toBe(false);
});

test("all routes send Baseline CSP and security headers without unsafe directives", () => {
  const rules = readVercelRules();
  expect(rules.map((rule) => rule.source)).toEqual(["/assets/(.*)", "/(.*)"]);
  const globalHeaders = new Map(
    (rules[1]?.headers ?? []).map((h) => [
      String(h.key ?? "").toLowerCase(),
      String(h.value ?? ""),
    ]),
  );
  expect(globalHeaders.has("cache-control")).toBe(false);
  expect(globalHeaders.get("x-content-type-options")).toBe("nosniff");
  expect(globalHeaders.get("x-frame-options")).toBe("DENY");
  expect(globalHeaders.get("referrer-policy")).toBe(
    "strict-origin-when-cross-origin",
  );
  expect(globalHeaders.get("permissions-policy")).toContain("camera=()");

  const csp = globalHeaders.get("content-security-policy") ?? "";
  for (const directive of [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ]) {
    expect(csp).toContain(directive);
  }
  // Disallow any 'unsafe-*' CSP directive (inline styles/scripts or dynamic evaluation).
  expect(csp).not.toContain("'unsafe-");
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
