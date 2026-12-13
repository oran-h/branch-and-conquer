export const FINDING_LIMIT = 200;

const ALLOWED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "github.com",
  "api.github.com",
  "api.vercel.com",
  "opengameart.org",
  "get.webgl.org",
  "www.w3.org",
  "branch-and-conquer.vercel.app",
  "example.com",
]);
// RFC 2606 names cannot resolve to a real host.
const RESERVED_HOST = /(^|\.)(example|invalid|test|localhost)$/;

const CODE = /\.(?:[cm]?[jt]sx?|html?|css|vue|svelte)$/;
const MEDIA =
  /\.(?:png|jpe?g|webp|gif|avif|ico|ogg|wav|mp3|m4a|flac|glb|ktx2|basis|woff2?|ttf|otf|mp4|webm)$/i;
const EXECUTABLE =
  /\.(?:exe|dll|so|dylib|node|sh|bash|zsh|ps1|psm1|bat|cmd|com|scr|msi|vbs|jar|class|wasm|bin|apk|deb|rpm)$/i;
const MANIFEST = /(^|\/)package\.json$/;
const LOCKFILE = /(^|\/)pnpm-lock\.yaml$/;
const PACKAGE_CONFIG = /(^|\/)(pnpm-workspace\.yaml|\.npmrc|\.yarnrc(\.yml)?)$/;

// Bidirectional overrides, zero-width characters and Unicode tag characters
// can hide code from reviewers or smuggle instructions to review agents.
const HIDDEN_UNICODE =
  /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|\uDB40[\uDC00-\uDC7F]/;

function isTest(path) {
  return (
    path.startsWith("tests/") ||
    path.startsWith("packages/testing/") ||
    (/\.(?:test|spec)\.[^/]+$/.test(path) && !path.startsWith("scripts/"))
  );
}
function isRuntime(path) {
  return (
    !isTest(path) &&
    (/^(apps\/web\/src|apps\/web\/public|packages\/[^/]+\/src)\//.test(path) ||
      path === "apps/web/index.html")
  );
}

const SENSITIVE_OR_ARTIFACT_FILE =
  /(?:^|\/)(?:\.env(?:\.(?!example$)[^/]+)?|\.DS_Store|\.cursor\/.*|.*\.tsbuildinfo|.*\.(?:pem|key|p12|pfx))$/;
const SECRET_TOKEN =
  /\b(?:gh[pous]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|gsk_[A-Za-z0-9]{20,}|AIzaSy[A-Za-z0-9_-]{30,}|nvapi-[A-Za-z0-9_-]{20,})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;
const PERSONAL_LOCAL_PATH = /(?:C:[\\/]|\/)Users[\\/][A-Za-z0-9._-]+(?=[\\/])/i;
const PRIVATE_AGENT_LEAK =
  /\b(?:bac_triage|agno\.agent|ai-gateway\.kilo\.ai|nemotron-3|gpt-oss-120b)\b/i;

const RULES = [
  {
    rule: "hidden-unicode",
    applies: () => true,
    test: (line) => HIDDEN_UNICODE.test(line),
  },
  {
    rule: "obfuscated-blob",
    applies: (path) => CODE.test(path),
    test: (line) =>
      (/[A-Za-z0-9+/=_-]{200,}/.test(line) &&
        !/data:(?:image|font|audio)\//.test(line)) ||
      /(?:\\x[0-9a-fA-F]{2}){8,}|(?:\\u[0-9a-fA-F]{4}){8,}/.test(line) ||
      /fromCharCode\s*\(\s*\d+(?:\s*,\s*\d+){4,}/.test(line),
  },
  {
    rule: "minified-line",
    applies: (path) => CODE.test(path),
    test: (line) => line.length > 2500,
  },
  {
    rule: "dynamic-code",
    applies: (path) => CODE.test(path),
    test: (line, path) =>
      /\beval\b/.test(line) ||
      (isRuntime(path) &&
        (/\bnew\s+Function\s*\(/.test(line) ||
          /\bset(?:Timeout|Interval)\s*\(\s*["'`]/.test(line) ||
          /\b(?:globalThis|window|self|document)\s*\[/.test(line) ||
          /\batob\s*\(/.test(line))),
  },
  {
    rule: "network-access",
    applies: (path) => CODE.test(path) && isRuntime(path),
    test: (line) =>
      /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b|\bRTCPeerConnection\b|\bimportScripts\s*\(|\bimport\s*\(\s*["'`]https?:/.test(
        line,
      ),
  },
  {
    rule: "system-access",
    applies: (path) => CODE.test(path) && (isRuntime(path) || isTest(path)),
    test: (line, path) =>
      /\bchild_process\b|["'`]node:(?:net|http|https|dgram|tls)["'`]/.test(
        line,
      ) ||
      (isRuntime(path) &&
        (/\bprocess\.env\b|\brequire\s*\(/.test(line) ||
          /["'`]node:(?:fs|os|worker_threads)["'`]/.test(line))),
  },
  {
    rule: "browser-secrets",
    applies: (path) => CODE.test(path) && isRuntime(path),
    test: (line) =>
      /\bdocument\.cookie\b|\bnavigator\.credentials\b/.test(line),
  },
  {
    rule: "external-url",
    applies: (path) => CODE.test(path),
    test: (line) =>
      [...line.matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)].some(
        ([, host]) =>
          !ALLOWED_HOSTS.has(host.toLowerCase()) &&
          !RESERVED_HOST.test(host.toLowerCase()),
      ),
  },
  {
    rule: "install-script",
    applies: (path) => MANIFEST.test(path),
    test: (line) =>
      /^\s*"(?:(?:pre|post)?install|prepare|(?:pre|post)?pack|prepublish(?:Only)?)"\s*:/.test(
        line,
      ),
  },
  {
    rule: "dependency-change",
    applies: (path) => MANIFEST.test(path),
    test: (line) => {
      const match = line.match(
        /^\s*"([^"]+)"\s*:\s*"(?:[~^<>=]*\d|\*|latest|workspace:|npm:|git|github:|https?:|file:|link:)/,
      );
      return (
        Boolean(match) && !["version", "node", "pnpm", "npm"].includes(match[1])
      );
    },
  },
  {
    rule: "non-registry-source",
    applies: (path) => MANIFEST.test(path) || LOCKFILE.test(path),
    test: (line) =>
      /\b(?:git\+|git:\/\/|github:|gitlab:|bitbucket:|tarball:)|codeload\.github\.com|https?:\/\/(?!registry\.npmjs\.org)/.test(
        line,
      ),
  },
  {
    rule: "package-manager-config",
    applies: (path) => PACKAGE_CONFIG.test(path),
    test: (line) => line.trim() !== "",
  },
  {
    rule: "secret-or-token",
    applies: (path) => !LOCKFILE.test(path),
    test: (line) => SECRET_TOKEN.test(line),
  },
  {
    rule: "personal-local-path",
    applies: (path) => !LOCKFILE.test(path) && !isTest(path),
    test: (line) => PERSONAL_LOCAL_PATH.test(line),
  },
  {
    rule: "private-agent-leak",
    applies: (path) => !LOCKFILE.test(path) && !isTest(path),
    test: (line) => PRIVATE_AGENT_LEAK.test(line),
  },
];

function* addedLines(patch) {
  let line = 0;
  for (const text of patch.split("\n")) {
    const hunk = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) line = Number(hunk[1]);
    else if (text.startsWith("+")) {
      const body = text.slice(1);
      yield { line, text: line === 1 ? body.replace(/^\uFEFF/, "") : body };
      line++;
    } else if (text.startsWith(" ")) line++;
  }
}

function fileFindings(file) {
  const path = file.filename;
  if (file.status === "removed") return [];
  const findings = [];
  if (EXECUTABLE.test(path))
    findings.push({ path, line: 0, rule: "executable-file" });
  if (SENSITIVE_OR_ARTIFACT_FILE.test(path))
    findings.push({ path, line: 0, rule: "sensitive-or-artifact-file" });
  if (typeof file.patch !== "string") {
    const pureRename = file.status === "renamed" && !file.changes;
    if (!MEDIA.test(path) && !EXECUTABLE.test(path) && !pureRename)
      findings.push({ path, line: 0, rule: "unreviewable-diff" });
    return findings;
  }
  if (MEDIA.test(path))
    findings.push({ path, line: 0, rule: "disguised-text-file" });
  for (const { line, text } of addedLines(file.patch))
    for (const { rule, applies, test } of RULES)
      if (applies(path) && test(text, path))
        findings.push({ path, line, rule });
  return findings;
}

/**
 * Deterministic heuristics over added lines only. Findings raise the review
 * requirement; they do not prove that a change is safe or malicious.
 */
export function suspiciousFindings(files) {
  // Locale-independent ordering keeps the gate and local harness digests equal.
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const findings = files
    .flatMap(fileFindings)
    .sort(
      (a, b) =>
        order(a.path, b.path) || a.line - b.line || order(a.rule, b.rule),
    );
  if (findings.length <= FINDING_LIMIT) return findings;
  return [
    ...findings.slice(0, FINDING_LIMIT),
    { path: "", line: 0, rule: "finding-limit" },
  ];
}
