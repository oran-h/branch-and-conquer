import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TARGET_ROOTS = [".claude/skills", ".gemini/skills"];

/**
 * Local helper for contributors using Claude Code or Gemini CLI alongside
 * Codex/Antigravity. Links tool-specific skill folders to `.agents/skills`
 * without duplicating markdown files.
 */
export function syncAgentSkillLinks(repoRoot, { checkOnly = false } = {}) {
  const canonical = path.join(repoRoot, ".agents", "skills");
  if (!fs.existsSync(canonical)) {
    throw new Error(`Canonical skills directory not found: ${canonical}`);
  }

  const actions = [];
  for (const relTarget of TARGET_ROOTS) {
    const targetPath = path.join(repoRoot, relTarget);
    const parentDir = path.dirname(targetPath);

    let stat = null;
    try {
      stat = fs.lstatSync(targetPath);
    } catch {
      stat = null;
    }

    if (stat) {
      if (stat.isSymbolicLink()) {
        const resolved = path.resolve(parentDir, fs.readlinkSync(targetPath));
        if (resolved === canonical) {
          actions.push({ target: relTarget, status: "ok" });
          continue;
        }
        actions.push({ target: relTarget, status: "wrong-target", resolved });
        continue;
      }
      actions.push({
        target: relTarget,
        status: "conflict",
        reason:
          "Path exists and is not a symlink/junction; remove manually before syncing.",
      });
      continue;
    }

    if (checkOnly) {
      actions.push({ target: relTarget, status: "missing" });
      continue;
    }

    fs.mkdirSync(parentDir, { recursive: true });
    const linkType = process.platform === "win32" ? "junction" : "dir";
    const linkTarget =
      process.platform === "win32"
        ? canonical
        : path.relative(parentDir, canonical);
    fs.symlinkSync(linkTarget, targetPath, linkType);
    actions.push({ target: relTarget, status: "linked" });
  }
  return actions;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
  );
  const checkOnly = process.argv.includes("--check");
  const results = syncAgentSkillLinks(repoRoot, { checkOnly });
  let hasProblems = false;
  for (const item of results) {
    console.log(
      `${item.target}: ${item.status}${item.reason ? ` (${item.reason})` : ""}`,
    );
    if (item.status === "conflict" || item.status === "wrong-target") {
      hasProblems = true;
    }
  }
  if (hasProblems) {
    process.exit(1);
  }
}
