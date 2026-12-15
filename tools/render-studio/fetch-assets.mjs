// Download the exact CC0 inputs recorded with the shipped PBR assets.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ALLOWED_HOST = "dl.polyhaven.org";
const ALLOWED_PATH_PREFIX = "/file/ph-assets/";
const SAFE_RELATIVE_PATH = /^[a-z0-9_]+\/[a-z0-9_]+\.jpg$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * Validates one manifest entry and returns its verified URL, SHA-256 digest,
 * and resolved destination path inside `assetsRoot`.
 */
export function resolveTextureEntry(entry, assetsRoot) {
  if (!entry || typeof entry !== "object") {
    throw new Error("Texture manifest entry must be an object");
  }
  if (typeof entry.path !== "string" || !SAFE_RELATIVE_PATH.test(entry.path)) {
    throw new Error(`Unsafe texture path: ${String(entry.path)}`);
  }
  const root = path.resolve(assetsRoot);
  const destination = path.resolve(root, entry.path);
  if (!destination.startsWith(root + path.sep)) {
    throw new Error(`Texture path escapes assets directory: ${entry.path}`);
  }
  if (typeof entry.sha256 !== "string" || !SHA256_HEX.test(entry.sha256)) {
    throw new Error(`Invalid texture sha256 for ${entry.path}`);
  }
  if (typeof entry.url !== "string") {
    throw new Error(`Missing texture URL for ${entry.path}`);
  }
  const parsed = new URL(entry.url);
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== ALLOWED_HOST ||
    parsed.port !== "" ||
    !parsed.pathname.startsWith(ALLOWED_PATH_PREFIX) ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new Error(`Untrusted texture URL for ${entry.path}`);
  }
  return {
    path: entry.path,
    url: parsed.href,
    sha256: entry.sha256,
    destination,
  };
}

/** Downloads and SHA-256 verifies all textures declared in `manifest`. */
export async function fetchTextureAssets({
  manifest,
  assetsRoot,
  fetchImpl = fetch,
  log = (line) => console.log(line),
}) {
  if (!manifest || !Array.isArray(manifest.files)) {
    throw new Error("Texture manifest must include a files array");
  }
  const entries = manifest.files.map((entry) =>
    resolveTextureEntry(entry, assetsRoot),
  );
  for (const entry of entries) {
    const response = await fetchImpl(entry.url, { redirect: "error" });
    if (!response.ok) {
      throw new Error(
        `Texture download failed: ${entry.path} (${response.status})`,
      );
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (digest !== entry.sha256) {
      throw new Error(`Texture checksum mismatch: ${entry.path}`);
    }
    await mkdir(path.dirname(entry.destination), { recursive: true });
    await writeFile(entry.destination, bytes);
    log(`Verified ${entry.path}`);
  }
}

async function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const manifest = JSON.parse(
    await readFile(new URL("./texture-sources.json", import.meta.url), "utf8"),
  );
  await fetchTextureAssets({
    manifest,
    assetsRoot: path.join(here, "assets"),
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  await main();
}
