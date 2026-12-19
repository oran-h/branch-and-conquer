export interface ParsedSkillFrontmatter {
  frontmatter: Record<string, string>;
  metadata: Record<string, string>;
  body: string;
}

export interface ValidatedSkillSummary {
  name: string;
  domain: string;
  status: string;
  lines: number;
  relPath: string;
}

export interface SkillsValidationResult {
  ok: boolean;
  errors: string[];
  skillCount: number;
  catalogTokens: number;
  skills: ValidatedSkillSummary[];
}

export interface AdrValidationResult {
  ok: boolean;
  errors: string[];
  adrCount: number;
}

export interface PointerValidationResult {
  ok: boolean;
  errors: string[];
}

export interface RepoKnowledgeBaseValidationResult {
  ok: boolean;
  errors: string[];
  skillCount: number;
  catalogTokens: number;
  adrCount: number;
  skills: ValidatedSkillSummary[];
}

export function parseSkillFrontmatter(
  markdown: string,
): ParsedSkillFrontmatter | null;
export function scanForSensitiveLeaks(
  text: string,
  sourceLabel: string,
): string[];
export function validateSkillsCatalog(repoRoot: string): SkillsValidationResult;
export function validateAdrIndex(repoRoot: string): AdrValidationResult;
export function validateClaudePointer(
  repoRoot: string,
): PointerValidationResult;
export function validateRepoKnowledgeBase(
  repoRoot: string,
): RepoKnowledgeBaseValidationResult;
