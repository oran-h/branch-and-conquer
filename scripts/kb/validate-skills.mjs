import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_NAME_CHARS = 64;
const MAX_DESCRIPTION_CHARS = 1024;
const MAX_SKILL_LINES = 220;
const MAX_CATALOG_TOKENS = 1500;
const VALID_STATUSES = new Set([
  "active",
  "experimental",
  "deprecated",
  "superseded",
]);
const REQUIRED_METADATA_KEYS = [
  "schema_version",
  "kb_layer",
  "owner",
  "domain",
  "status",
  "ssot_docs",
];

const SENSITIVE_PATTERNS = [
  { label: "windows-user-path", re: /[A-Za-z]:\\Users\\[^\s"'`]+/g },
  { label: "macos-user-path", re: /\/Users\/[A-Za-z0-9._-]+\/[^\s"'`]*/g },
  { label: "github-pat", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/g },
  {
    label: "api-key-prefix",
    re: /\b(?:gsk_[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{25,}|nvapi-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{20,})\b/g,
  },
  { label: "private-key-block", re: /BEGIN [A-Z0-9 ]*PRIVATE KEY/g },
  {
    label: "hidden-unicode",
    re: /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|\uDB40[\uDC00-\uDC7F]/g,
  },
  { label: "hidden-html-comment", re: /<!--[\s\S]*?-->/g },
  {
    label: "prompt-override",
    re: /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b/gi,
  },
];

function stripQuotes(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Parse YAML frontmatter (including top-level folded scalars and one-level
 * nested maps like `metadata:`) without third-party dependencies.
 */
export function parseSkillFrontmatter(markdown) {
  const normalized = markdown.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return null;
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    return null;
  }

  const rawFrontmatter = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5).trim();
  const lines = rawFrontmatter.split("\n");

  const frontmatter = {};
  const metadata = {};
  let activeBlockKey = null;
  let activeBlockLines = [];
  let inMetadata = false;

  const flushBlock = () => {
    if (activeBlockKey !== null) {
      frontmatter[activeBlockKey] = activeBlockLines
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      activeBlockKey = null;
      activeBlockLines = [];
    }
  };

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) {
      continue;
    }

    const isIndented = rawLine.startsWith("  ") || rawLine.startsWith("\t");
    if (activeBlockKey !== null && isIndented) {
      activeBlockLines.push(rawLine.trim());
      continue;
    }
    flushBlock();

    if (inMetadata && isIndented) {
      const colonIdx = rawLine.indexOf(":");
      if (colonIdx !== -1) {
        const key = rawLine.slice(0, colonIdx).trim();
        const val = stripQuotes(rawLine.slice(colonIdx + 1));
        metadata[key] = val;
      }
      continue;
    }

    inMetadata = false;
    const colonIdx = rawLine.indexOf(":");
    if (colonIdx === -1) {
      continue;
    }
    const key = rawLine.slice(0, colonIdx).trim();
    const rest = rawLine.slice(colonIdx + 1).trim();

    if (key === "metadata" && rest === "") {
      inMetadata = true;
      continue;
    }
    if (rest === ">-" || rest === ">" || rest === "|-" || rest === "|") {
      activeBlockKey = key;
      activeBlockLines = [];
      continue;
    }
    frontmatter[key] = stripQuotes(rest);
  }
  flushBlock();

  return { frontmatter, metadata, body };
}

export function scanForSensitiveLeaks(text, sourceLabel) {
  const hits = [];
  for (const { label, re } of SENSITIVE_PATTERNS) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      hits.push(
        `${sourceLabel}: forbidden sensitive pattern (${label}): ${match[0].slice(0, 32)}`,
      );
    }
  }
  return hits;
}

export function validateSkillsCatalog(repoRoot) {
  const errors = [];
  const skillsDir = path.join(repoRoot, ".agents", "skills");
  if (!fs.existsSync(skillsDir) || !fs.statSync(skillsDir).isDirectory()) {
    return {
      ok: false,
      errors: [".agents/skills directory does not exist"],
      skillCount: 0,
      catalogTokens: 0,
      skills: [],
    };
  }

  const dirs = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  if (dirs.length === 0) {
    errors.push(".agents/skills contains no skill directories");
  }

  const skills = [];
  let catalogChars = 0;
  const seenNames = new Set();

  for (const dirName of dirs) {
    const skillPath = path.join(skillsDir, dirName, "SKILL.md");
    const relPath = `.agents/skills/${dirName}/SKILL.md`;
    if (!fs.existsSync(skillPath)) {
      errors.push(`${relPath}: missing SKILL.md`);
      continue;
    }

    const raw = fs.readFileSync(skillPath, "utf8");
    const lineCount = raw.replace(/\r\n/g, "\n").split("\n").length;
    if (lineCount > MAX_SKILL_LINES) {
      errors.push(
        `${relPath}: ${lineCount} lines exceeds max ${MAX_SKILL_LINES} lines`,
      );
    }

    errors.push(...scanForSensitiveLeaks(raw, relPath));

    const parsed = parseSkillFrontmatter(raw);
    if (!parsed) {
      errors.push(`${relPath}: missing or malformed YAML frontmatter`);
      continue;
    }

    const { frontmatter, metadata, body } = parsed;
    const name = frontmatter.name ?? "";
    const description = frontmatter.description ?? "";

    if (!name) {
      errors.push(`${relPath}: missing required frontmatter field 'name'`);
    } else {
      if (name !== dirName) {
        errors.push(
          `${relPath}: frontmatter name '${name}' must match folder '${dirName}'`,
        );
      }
      if (name.length > MAX_NAME_CHARS || !SKILL_NAME_RE.test(name)) {
        errors.push(`${relPath}: invalid skill name '${name}'`);
      }
      if (seenNames.has(name)) {
        errors.push(`${relPath}: duplicate skill name '${name}'`);
      }
      seenNames.add(name);
    }

    if (!description) {
      errors.push(
        `${relPath}: missing required frontmatter field 'description'`,
      );
    } else if (description.length > MAX_DESCRIPTION_CHARS) {
      errors.push(
        `${relPath}: description length ${description.length} exceeds ${MAX_DESCRIPTION_CHARS}`,
      );
    }

    if (!body) {
      errors.push(`${relPath}: empty markdown body`);
    }

    for (const reqKey of REQUIRED_METADATA_KEYS) {
      if (!metadata[reqKey]) {
        errors.push(`${relPath}: missing required metadata.${reqKey}`);
      }
    }

    if (metadata.status && !VALID_STATUSES.has(metadata.status)) {
      errors.push(`${relPath}: invalid metadata.status '${metadata.status}'`);
    }

    if (metadata.ssot_docs) {
      const docPaths = metadata.ssot_docs
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      if (docPaths.length === 0) {
        errors.push(
          `${relPath}: metadata.ssot_docs must list at least one repo file`,
        );
      }
      for (const docPath of docPaths) {
        const fullDocPath = path.join(repoRoot, docPath);
        if (!fs.existsSync(fullDocPath)) {
          errors.push(
            `${relPath}: metadata.ssot_docs target not found: '${docPath}'`,
          );
        }
      }
    }

    catalogChars += name.length + description.length + 12;
    skills.push({
      name,
      domain: metadata.domain ?? "",
      status: metadata.status ?? "",
      lines: lineCount,
      relPath,
    });
  }

  const catalogTokens = Math.ceil(catalogChars / 4);
  if (catalogTokens > MAX_CATALOG_TOKENS) {
    errors.push(
      `Catalog discovery budget exceeded: ~${catalogTokens} tokens > max ${MAX_CATALOG_TOKENS}`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    skillCount: skills.length,
    catalogTokens,
    skills,
  };
}

export function validateAdrIndex(repoRoot) {
  const errors = [];
  const decisionsDir = path.join(repoRoot, "docs", "decisions");
  const indexPath = path.join(decisionsDir, "INDEX.md");
  const templatePath = path.join(decisionsDir, "TEMPLATE.md");

  if (!fs.existsSync(indexPath)) {
    errors.push("docs/decisions/INDEX.md is missing");
    return { ok: false, errors, adrCount: 0 };
  }
  if (!fs.existsSync(templatePath)) {
    errors.push("docs/decisions/TEMPLATE.md is missing");
  }

  const indexText = fs.readFileSync(indexPath, "utf8");
  errors.push(...scanForSensitiveLeaks(indexText, "docs/decisions/INDEX.md"));

  const adrFiles = fs
    .readdirSync(decisionsDir)
    .filter((f) => /^\d{3}-.+\.md$/.test(f))
    .sort();

  for (const adrFile of adrFiles) {
    if (!indexText.includes(adrFile)) {
      errors.push(`docs/decisions/INDEX.md does not link ADR '${adrFile}'`);
    }
  }

  return { ok: errors.length === 0, errors, adrCount: adrFiles.length };
}

export function validateClaudePointer(repoRoot) {
  const errors = [];
  const claudePath = path.join(repoRoot, "CLAUDE.md");
  if (!fs.existsSync(claudePath)) {
    return { ok: false, errors: ["CLAUDE.md pointer is missing"] };
  }
  const text = fs.readFileSync(claudePath, "utf8");
  const lines = text.replace(/\r\n/g, "\n").split("\n").length;
  if (lines > 25) {
    errors.push(
      `CLAUDE.md should remain a thin pointer (<=25 lines, got ${lines})`,
    );
  }
  if (!text.includes("AGENTS.md")) {
    errors.push(
      "CLAUDE.md must reference AGENTS.md as the single source of truth",
    );
  }
  if (!text.includes(".agents/skills")) {
    errors.push("CLAUDE.md must reference .agents/skills/");
  }
  errors.push(...scanForSensitiveLeaks(text, "CLAUDE.md"));
  return { ok: errors.length === 0, errors };
}

export function validateRepoKnowledgeBase(repoRoot) {
  const skillsRes = validateSkillsCatalog(repoRoot);
  const adrRes = validateAdrIndex(repoRoot);
  const claudeRes = validateClaudePointer(repoRoot);
  const errors = [...skillsRes.errors, ...adrRes.errors, ...claudeRes.errors];
  return {
    ok: errors.length === 0,
    errors,
    skillCount: skillsRes.skillCount,
    catalogTokens: skillsRes.catalogTokens,
    adrCount: adrRes.adrCount,
    skills: skillsRes.skills,
  };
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
  const result = validateRepoKnowledgeBase(repoRoot);
  if (!result.ok) {
    console.error("Knowledge base validation FAILED:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `Knowledge base validation passed: ${result.skillCount} skills (~${result.catalogTokens} catalog tokens), ${result.adrCount} ADRs indexed, 0 leaks.`,
  );
}
