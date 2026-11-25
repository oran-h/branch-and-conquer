// Download the exact CC0 inputs recorded with the shipped PBR assets.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(
  await readFile(new URL("./texture-sources.json", import.meta.url), "utf8"),
);
for (const file of manifest.files) {
  const response = await fetch(file.url);
  if (!response.ok)
    throw new Error(
      `Texture download failed: ${file.path} (${response.status})`,
    );
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== file.sha256)
    throw new Error(`Texture checksum mismatch: ${file.path}`);
  const destination = path.join(here, "assets", file.path);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
  console.log(`Verified ${file.path}`);
}
