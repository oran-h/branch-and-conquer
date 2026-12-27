import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, parse, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  expectedAssetCacheControl,
  expectedRootSecurityHeaders,
} from "../verify-live.mjs";
import { assertSha } from "./github.mjs";

const MAX_STATIC_FILES = 1000;
const MAX_STATIC_BYTES = 50_000_000;
const HEADER_KEY_PATTERN = /^[A-Za-z0-9-]+$/;

/**
 * Translates a `vercel.json` header `source` pattern (`/(.*)`, `/assets/(.*)`)
 * into a Cloudflare Pages / static host `_headers` path rule (`/*`, `/assets/*`) (#1048).
 */
export function vercelSourceToStaticHeadersPath(source) {
  if (typeof source !== "string" || !source.startsWith("/")) {
    throw new Error(`Invalid vercel.json header source: ${String(source)}`);
  }
  if (/[\r\n\s]/.test(source)) {
    throw new Error(`Whitespace forbidden in header source: ${source}`);
  }
  if (source === "/(.*)") return "/*";
  if (source.endsWith("/(.*)")) {
    const prefix = source.slice(0, -"/(.*)".length);
    if (!/^\/[A-Za-z0-9._/-]+$/.test(prefix)) {
      throw new Error(`Unsupported regex header source: ${source}`);
    }
    return `${prefix}/*`;
  }
  if (!/^\/[A-Za-z0-9._/-]*$/.test(source)) {
    throw new Error(`Unsupported regex header source: ${source}`);
  }
  return source;
}

/**
 * Generates a validated `_headers` file from `vercel.json`, enforcing presence
 * of all root security headers and `/assets/*` immutable caching with zero CR/LF injection (#1048).
 */
export function buildStaticHeadersFile(vercelJson) {
  const requiredCache = expectedAssetCacheControl(vercelJson);
  const requiredRoot = expectedRootSecurityHeaders(vercelJson);
  if (!requiredCache || Object.keys(requiredRoot).length === 0) {
    throw new Error(
      "vercel.json is missing required cache or security headers",
    );
  }

  const rules = Array.isArray(vercelJson?.headers) ? vercelJson.headers : [];
  const blocks = [];

  for (const rule of rules) {
    const targetPath = vercelSourceToStaticHeadersPath(rule?.source);
    const entries = Array.isArray(rule?.headers) ? rule.headers : [];
    if (entries.length === 0) continue;

    const lines = [targetPath];
    for (const entry of entries) {
      const key = typeof entry?.key === "string" ? entry.key.trim() : "";
      const value = typeof entry?.value === "string" ? entry.value.trim() : "";
      if (!HEADER_KEY_PATTERN.test(key)) {
        throw new Error(`Invalid HTTP header name: ${String(entry?.key)}`);
      }
      if (!value || /[\r\n]/.test(value)) {
        throw new Error(`Invalid or newline-injected header value for ${key}`);
      }
      lines.push(`  ${key}: ${value}`);
    }
    blocks.push(lines.join("\n"));
  }

  if (blocks.length === 0) {
    throw new Error("No header blocks generated from vercel.json");
  }
  return `${blocks.join("\n\n")}\n`;
}

function walkDistFiles(rootDir) {
  if (!existsSync(rootDir)) {
    throw new Error("Source dist directory does not exist");
  }
  const rootStat = lstatSync(rootDir);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error("Source dist directory must be a regular directory");
  }

  const files = [];
  let totalBytes = 0;

  function visit(currentDir, prefix = "") {
    for (const name of readdirSync(currentDir).sort()) {
      if (name.startsWith("_")) {
        throw new Error(
          `Source dist directory must not contain underscore files: ${name}`,
        );
      }
      const fullPath = join(currentDir, name);
      const stat = lstatSync(fullPath);
      const relPosix = prefix ? `${prefix}/${name}` : name;
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlinks are forbidden in static output: ${relPosix}`);
      }
      if (stat.isDirectory()) {
        visit(fullPath, relPosix);
        continue;
      }
      if (!stat.isFile()) {
        throw new Error(`Unsupported entry in static output: ${relPosix}`);
      }
      totalBytes += stat.size;
      if (files.length >= MAX_STATIC_FILES || totalBytes > MAX_STATIC_BYTES) {
        throw new Error("Static bundle exceeds file count or byte budget");
      }
      files.push({ fullPath, relPosix, size: stat.size });
    }
  }

  visit(rootDir);
  return files;
}

function pathsOverlap(dirA, dirB) {
  const relAtoB = relative(dirA, dirB);
  if (relAtoB === "" || (!relAtoB.startsWith("..") && !isAbsolute(relAtoB))) {
    return true;
  }
  const relBtoA = relative(dirB, dirA);
  return relBtoA === "" || (!relBtoA.startsWith("..") && !isAbsolute(relBtoA));
}

/**
 * Stages a verified static disaster-recovery bundle in `outDir` with `_headers`
 * generated from `vercel.json`, keeping `distDir` completely untouched (#1048).
 */
export function prepareStaticDrBundle({
  distDir,
  outDir,
  expectedRevision,
  vercelJson,
}) {
  const sha = assertSha(expectedRevision, "expected revision");
  const resolvedDist = resolve(distDir);
  const resolvedOut = resolve(outDir);
  if (
    resolvedOut === parse(resolvedOut).root ||
    pathsOverlap(resolvedDist, resolvedOut)
  ) {
    throw new Error(
      "Static DR output directory must be separate from source dist directory",
    );
  }

  const headersText = buildStaticHeadersFile(vercelJson);
  const entries = walkDistFiles(resolvedDist);

  if (!entries.some((e) => e.relPosix === "index.html")) {
    throw new Error("Missing index.html in static output");
  }
  if (!entries.some((e) => e.relPosix.startsWith("assets/"))) {
    throw new Error("Missing assets/ directory in static output");
  }
  const buildInfoEntry = entries.find((e) => e.relPosix === "build-info.json");
  if (!buildInfoEntry) {
    throw new Error("Missing build-info.json in static output");
  }
  const buildInfo = JSON.parse(readFileSync(buildInfoEntry.fullPath, "utf8"));
  if (buildInfo?.revision !== sha) {
    throw new Error(
      `Build revision mismatch: expected ${sha}, got ${String(buildInfo?.revision)}`,
    );
  }

  rmSync(resolvedOut, { recursive: true, force: true });
  mkdirSync(resolvedOut, { recursive: true });

  for (const entry of entries) {
    const dst = join(resolvedOut, ...entry.relPosix.split("/"));
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(entry.fullPath, dst);
  }

  writeFileSync(join(resolvedOut, "_headers"), headersText, "utf8");
  return {
    copiedFiles: entries.length,
    headersPath: join(resolvedOut, "_headers"),
  };
}

function main() {
  const [distArg, outArg] = process.argv.slice(2);
  if (!distArg || !outArg) {
    console.error(
      "Usage: EXPECTED_REVISION=<40-char-sha> node scripts/ci/static-dr.mjs <dist-dir> <out-dir>",
    );
    return 1;
  }
  const vercelJson = JSON.parse(readFileSync(resolve("vercel.json"), "utf8"));
  const result = prepareStaticDrBundle({
    distDir: distArg,
    outDir: outArg,
    expectedRevision: process.env.EXPECTED_REVISION,
    vercelJson,
  });
  console.log(
    `static-dr: staged ${result.copiedFiles} files + _headers in ${resolve(outArg)}`,
  );
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  process.exitCode = main();
}
