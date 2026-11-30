import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { readArtifact } from "./artifacts.mjs";

const digest = (data) => createHash("sha256").update(data).digest("hex");

const DEFAULT_CACHE = "public, max-age=0, must-revalidate";
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";
const cacheDirectives = (text) =>
  text
    .toLowerCase()
    .split(",")
    .map((part) => part.trim())
    .sort()
    .join(",");

// Workers consumes _headers as deployment metadata, not a publicly served file.
// Support only the reviewed fingerprinted-asset rule; broader rules need review.
function hasAssetCacheRule(work, root) {
  if (!existsSync(resolve(root, "_headers"))) return false;
  const lines = readArtifact(work, "apps/web/dist/_headers", 65536)
    .toString("utf8")
    .split("\n")
    .filter((line) => line.trim() && !line.trimStart().startsWith("#"));
  if (
    lines.length !== 2 ||
    lines[0] !== "/assets/*" ||
    !/^[ \t]+cache-control:\s*/i.test(lines[1]) ||
    cacheDirectives(lines[1].trim().replace(/^cache-control:\s*/i, "")) !==
      cacheDirectives(IMMUTABLE_CACHE)
  )
    throw new Error(
      "Unsupported static _headers metadata; review the isolated publisher before widening cache rules",
    );
  return true;
}

// Only read data from the already verified build; never evaluate build output.
export function deploymentManifest(work, revision) {
  const root = resolve(work, "apps/web/dist");
  if (lstatSync(root).isSymbolicLink() || !lstatSync(root).isDirectory())
    throw new Error("Deployment build must be a regular directory");
  const metadata = JSON.parse(
    readArtifact(work, "apps/web/dist/build-info.json", 65536),
  );
  if (metadata.revision !== revision)
    throw new Error("Build revision mismatch");
  const assetCache = hasAssetCacheRule(work, root);
  const files = [];
  let total = 0;
  function walk(directory, prefix = "") {
    for (const name of readdirSync(directory).sort()) {
      const file = resolve(directory, name),
        stat = lstatSync(file);
      const relative = prefix + name;
      if (stat.isSymbolicLink())
        throw new Error("Deployment assets must not be symlinks");
      if (stat.isDirectory()) walk(file, relative + "/");
      else {
        if (
          !stat.isFile() ||
          files.length >= 1000 ||
          (total += stat.size) > 50_000_000
        )
          throw new Error("Deployment manifest exceeds bounded static assets");
        const data = readArtifact(work, "apps/web/dist/" + relative);
        if (relative === "_headers") continue;
        if (
          assetCache &&
          relative.startsWith("assets/") &&
          !/-[A-Za-z0-9_-]{8,}\.[^./]+$/.test(relative)
        )
          throw new Error(
            "Immutable caching requires fingerprinted asset names: " + relative,
          );
        files.push({
          path:
            relative === "index.html"
              ? "/"
              : "/" + relative.split("/").map(encodeURIComponent).join("/"),
          bytes: data.length,
          digest: digest(data),
          ...(assetCache
            ? {
                cacheControl: relative.startsWith("assets/")
                  ? IMMUTABLE_CACHE
                  : DEFAULT_CACHE,
              }
            : {}),
        });
      }
    }
  }
  walk(root);
  if (!files.some((file) => file.path === "/"))
    throw new Error("Missing entry page");
  return files;
}

async function matches(response, file) {
  if (!response.ok) throw new Error("HTTP " + response.status);
  if (
    file.cacheControl &&
    cacheDirectives(response.headers.get("cache-control") ?? "") !==
      cacheDirectives(file.cacheControl)
  )
    throw new Error("Cache-Control differs from verified static metadata");
  const hash = createHash("sha256");
  let bytes = 0;
  if (!response.body) throw new Error("Missing response body");
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > file.bytes) throw new Error("Response exceeds verified size");
    hash.update(chunk);
  }
  if (bytes !== file.bytes || hash.digest("hex") !== file.digest)
    throw new Error("Bytes differ from verified build");
}

export async function waitForDeploymentAssets(
  baseUrl,
  manifest,
  {
    fetcher = fetch,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    attempts = 12,
    pauseMs = 5000,
  } = {},
) {
  let consecutive = 0,
    last = "Two consecutive matching observations required";
  for (let attempt = 0; attempt < attempts; attempt++) {
    const failures = [],
      signal = AbortSignal.timeout(30000);
    // Ordinary URLs, including / and /build-info.json: a cache-busted metadata
    // response alone cannot establish what a fresh browser will actually load.
    for (let start = 0; start < manifest.length; start += 6) {
      const batch = await Promise.all(
        manifest.slice(start, start + 6).map(async (file) => {
          try {
            const response = await fetcher(new URL(file.path, baseUrl), {
              redirect: "error",
              signal,
            });
            await matches(response, file);
            return null;
          } catch (error) {
            return file.path + ": " + error.message;
          }
        }),
      );
      failures.push(...batch.filter(Boolean));
    }
    if (failures.length) {
      consecutive = 0;
      last = failures.slice(0, 3).join("; ");
    } else if (++consecutive >= 2) return;
    if (attempt + 1 < attempts) await wait(pauseMs);
  }
  throw new Error("Deployed assets did not converge: " + last);
}
