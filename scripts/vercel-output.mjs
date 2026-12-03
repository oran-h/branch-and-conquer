#!/usr/bin/env node
// Verifies the Build Output API v3 artifact that `vercel build --prod` writes to
// `.vercel/output`. Deployments upload this prebuilt output, so the verifier
// checks what will actually be served rather than what the source intends.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const OUTPUT_DIR = ".vercel/output";

// Vercel ignores `_headers` (a Cloudflare convention), so it has no effect on
// the live site. It stays only because the legacy Cloudflare deployment still
// reads it. Remove this exception together with that file in PR 6.
export const KNOWN_UNUSED_STATIC_FILES = {
  _headers: "legacy Cloudflare cache rules; removed in PR 6",
};

/**
 * Returns human-readable problems; an empty list means the output is valid.
 * @param {{ config: unknown, vercelJson: unknown, files: string[] }} input
 *   `files` are POSIX paths relative to `.vercel/output/static`.
 */
export function verifyVercelOutput({ config, vercelJson, files }) {
  const problems = [];

  if (!isObject(config) || config.version !== 3) {
    problems.push(
      'config.json must declare "version": 3 (Build Output API v3)',
    );
  }
  if (!files.includes("index.html")) {
    problems.push("static output is missing index.html");
  }
  if (!files.some((file) => file.startsWith("assets/"))) {
    problems.push("static output has no assets/ directory");
  }
  // Any other underscore-prefixed file is one Vercel does not interpret, so it
  // would be published as plain text.
  for (const file of files) {
    if (file.startsWith("_") && !(file in KNOWN_UNUSED_STATIC_FILES)) {
      problems.push(
        `static output publishes ${file}, which Vercel does not interpret`,
      );
    }
  }

  // Every header rule declared in vercel.json must survive into config.json.
  for (const rule of arrayOf(
    isObject(vercelJson) ? vercelJson.headers : undefined,
  )) {
    const prefix = String(rule.source ?? "").replace(/\(\.\*\)$/, "");
    for (const { key, value } of arrayOf(rule.headers)) {
      if (!hasHeader(config, prefix, key, value)) {
        problems.push(`config.json lacks ${key}: ${value} for ${rule.source}`);
      }
    }
  }

  return problems;
}

// Vercel writes route sources as regular expressions, for example
// "^/assets(?:/(.*))$" for a vercel.json source of "/assets/(.*)". So an entry
// counts only if its regex matches a real path under the prefix and does not
// match the root page, which rules out catch-all routes.
const ROOT_PROBE = "/index.html";
function routeCovers(source, prefix) {
  let matcher;
  try {
    matcher = new RegExp(source);
  } catch {
    return false;
  }
  return matcher.test(prefix + "probe-asset.js") && !matcher.test(ROOT_PROBE);
}

function hasHeader(config, prefix, key, value) {
  if (!isObject(config)) return false;
  const entries = [...arrayOf(config.routes), ...arrayOf(config.headers)];
  return entries.some((entry) => {
    if (!isObject(entry)) return false;
    const sources = [entry.src, entry.source].filter(
      (s) => typeof s === "string",
    );
    if (!sources.some((source) => routeCovers(source, prefix))) return false;
    const wanted = key.toLowerCase();
    if (Array.isArray(entry.headers)) {
      return entry.headers.some(
        (header) =>
          String(header.key).toLowerCase() === wanted && header.value === value,
      );
    }
    if (isObject(entry.headers)) {
      return Object.entries(entry.headers).some(
        ([name, headerValue]) =>
          name.toLowerCase() === wanted && headerValue === value,
      );
    }
    return false;
  });
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function arrayOf(value) {
  return Array.isArray(value) ? value : [];
}

function listFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const absolute = join(entry.parentPath ?? entry.path, entry.name);
      return absolute
        .slice(directory.length + 1)
        .split(sep)
        .join("/");
    });
}

function main(root = process.cwd()) {
  const outputDir = resolve(root, OUTPUT_DIR);
  const configPath = join(outputDir, "config.json");
  if (!existsSync(configPath)) {
    console.error(`Missing ${configPath}. Run \`vercel build --prod\` first.`);
    return 1;
  }
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const vercelJson = JSON.parse(
    readFileSync(resolve(root, "vercel.json"), "utf8"),
  );
  const files = listFiles(join(outputDir, "static"));
  const problems = verifyVercelOutput({ config, vercelJson, files });
  for (const problem of problems) console.error(`vercel-output: ${problem}`);
  if (problems.length === 0)
    console.log(`vercel-output: ${files.length} static files verified`);
  return problems.length === 0 ? 0 : 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main();
}
