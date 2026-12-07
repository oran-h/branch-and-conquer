/**
 * Copies the shipped CC0 combat + UI sample bank to a Desktop folder for listening.
 * Usage: node tools/audio-preview/export-cc0-bank.mjs [outDir]
 */
import { cpSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const src = join(root, "apps/web/public/audio/sfx");
const outDir = resolve(
  process.argv[2] ??
    join(process.env.USERPROFILE ?? ".", "Desktop", "bac-338-cc0-samples"),
);

mkdirSync(outDir, { recursive: true });
const files = readdirSync(src).filter((name) => /\.(ogg|wav)$/i.test(name));
for (const name of files) {
  cpSync(join(src, name), join(outDir, name));
}
writeFileSync(
  join(outDir, "README.txt"),
  [
    "Branch & Conquer #338 CC0 sample bank (listening copy)",
    "",
    "Combat bangs: rubberduck 25 CC0 bang/firework SFX (OpenGameArt).",
    "UI cues: Kenney UI Audio + Interface Sounds (CC0).",
    "In-game: samples play first; synth remains only as fallback / restart FX.",
    "",
    ...files.map((name) => `- ${name}`),
    "",
  ].join("\n"),
);
console.log(`Copied ${files.length} files to:\n${outDir}`);
