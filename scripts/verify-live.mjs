#!/usr/bin/env node
// Checks the live site after a promotion: it must serve the commit that was
// deployed, and its hashed script must keep the immutable cache policy from
// vercel.json. Retries cover the short window before the alias switches over.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const LIVE_ORIGIN = "https://branch-and-conquer.vercel.app";
const INDEX_SCRIPT = /\/assets\/index-[\w-]+\.js/;

/** Extracts the Cache-Control policy declared for `/assets/(.*)` in `vercel.json`. */
export function expectedAssetCacheControl(vercelJson) {
  const assetRule = (vercelJson?.headers ?? []).find(
    (rule) => rule?.source === "/assets/(.*)",
  );
  const cacheHeader = (assetRule?.headers ?? []).find(
    (header) => header?.key?.toLowerCase() === "cache-control",
  );
  if (!cacheHeader?.value) {
    throw new Error(
      "vercel.json lacks a Cache-Control header for /assets/(.*)",
    );
  }
  return cacheHeader.value;
}

/** Extracts the security headers declared for `/(.*)` in `vercel.json`. */
export function expectedRootSecurityHeaders(vercelJson) {
  const rootRule = (vercelJson?.headers ?? []).find(
    (rule) => rule?.source === "/(.*)",
  );
  const entries = (rootRule?.headers ?? []).filter(
    (header) =>
      typeof header?.key === "string" &&
      header.key.trim() !== "" &&
      typeof header?.value === "string" &&
      header.value.trim() !== "",
  );
  if (entries.length === 0) {
    throw new Error("vercel.json lacks security headers for /(.*)");
  }
  return Object.fromEntries(
    entries.map((header) => [header.key.toLowerCase(), header.value]),
  );
}

/**
 * Returns problems with the live site; an empty list means it is correct.
 * @param {{ buildInfoText: string, indexHtml: string, assetCacheControl: string | null,
 *   expectedRevision: string, expectedCacheControl: string,
 *   rootHeaders?: Record<string, string | null> | null,
 *   expectedRootHeaders?: Record<string, string> | null }} input
 */
export function liveProblems({
  buildInfoText,
  indexHtml,
  assetCacheControl,
  expectedRevision,
  expectedCacheControl,
  rootHeaders = null,
  expectedRootHeaders = null,
}) {
  const problems = [];
  let buildInfo;
  try {
    buildInfo = JSON.parse(buildInfoText);
  } catch {
    return ["build-info.json is not valid JSON"];
  }
  if (buildInfo?.revision !== expectedRevision) {
    problems.push(
      `live revision ${buildInfo?.revision} does not match deployed commit ${expectedRevision}`,
    );
  }
  const asset = INDEX_SCRIPT.exec(indexHtml ?? "")?.[0];
  if (!asset) {
    problems.push("index.html does not reference a hashed index script");
  } else if (assetCacheControl !== expectedCacheControl) {
    problems.push(
      `${asset} has Cache-Control ${assetCacheControl ?? "(none)"}, expected ${expectedCacheControl}`,
    );
  }
  if (expectedRootHeaders) {
    const normalized = new Map(
      Object.entries(rootHeaders ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    for (const [key, expectedValue] of Object.entries(expectedRootHeaders)) {
      const actual = normalized.get(key.toLowerCase()) ?? null;
      if (actual !== expectedValue) {
        problems.push(
          `/ has ${key} ${actual ?? "(none)"}, expected ${expectedValue}`,
        );
      }
    }
  }
  return problems;
}

async function readLive(
  origin,
  expectedRevision,
  expectedCacheControl,
  expectedRootHeaders,
) {
  const buildInfoText = await (
    await fetch(`${origin}/build-info.json`, { cache: "no-store" })
  ).text();
  const indexResponse = await fetch(`${origin}/`, { cache: "no-store" });
  const indexHtml = await indexResponse.text();
  const rootHeaders = Object.fromEntries(
    Object.keys(expectedRootHeaders).map((key) => [
      key,
      indexResponse.headers.get(key),
    ]),
  );
  const asset = INDEX_SCRIPT.exec(indexHtml)?.[0];
  const assetCacheControl = asset
    ? (
        await fetch(origin + asset, { method: "HEAD", cache: "no-store" })
      ).headers.get("cache-control")
    : null;
  return liveProblems({
    buildInfoText,
    indexHtml,
    assetCacheControl,
    expectedRevision,
    expectedCacheControl,
    rootHeaders,
    expectedRootHeaders,
  });
}

async function main() {
  const expectedRevision = process.env.EXPECTED_REVISION;
  if (!/^[a-f0-9]{40}$/.test(expectedRevision ?? "")) {
    console.error("EXPECTED_REVISION must be the deployed commit SHA");
    return 1;
  }
  const vercelJson = JSON.parse(readFileSync("vercel.json", "utf8"));
  const expectedCacheControl = expectedAssetCacheControl(vercelJson);
  const expectedRootHeaders = expectedRootSecurityHeaders(vercelJson);
  let problems = ["not checked yet"];
  for (let attempt = 1; attempt <= 12 && problems.length > 0; attempt++) {
    try {
      problems = await readLive(
        LIVE_ORIGIN,
        expectedRevision,
        expectedCacheControl,
        expectedRootHeaders,
      );
    } catch (error) {
      problems = [`live request failed: ${error.message}`];
    }
    if (problems.length > 0) {
      console.log(`verify-live attempt ${attempt}: ${problems.join("; ")}`);
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
  }
  if (problems.length > 0) {
    console.error(`verify-live failed: ${problems.join("; ")}`);
    return 1;
  }
  console.log(`verify-live: ${LIVE_ORIGIN} serves ${expectedRevision}`);
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main();
}
