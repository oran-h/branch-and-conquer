import { createHash } from "node:crypto";
import { lstatSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { readArtifact } from "./artifacts.mjs";

const digest = (data) => createHash("sha256").update(data).digest("hex");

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
        files.push({
          path:
            relative === "index.html"
              ? "/"
              : "/" + relative.split("/").map(encodeURIComponent).join("/"),
          bytes: data.length,
          digest: digest(data),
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
