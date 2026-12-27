import { readdirSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Specs excluded by `playwright.feature.config.ts` (`testIgnore`), because they
 * belong to dedicated production smoke, perf, or full-match suites (#1044).
 */
export const NON_FEATURE_BROWSER_SPECS = Object.freeze(
  new Set([
    "smoke.spec.ts",
    "production.spec.ts",
    "selection-performance.spec.ts",
    "complete-match.spec.ts",
    "full-match.spec.ts",
  ]),
);

/**
 * Specs already executed unconditionally by the `ui-screenshots` job in `ci.yml`,
 * excluded from `resolveCiScopedSpecs` so PR CI never runs them twice (#1046).
 */
export const DEFAULT_CI_UI_SCREENSHOT_SPECS = Object.freeze(
  new Set([
    "tests/browser/main-menu-fit.spec.ts",
    "tests/browser/dialog-layout.spec.ts",
  ]),
);

const SAFE_BROWSER_SPEC_PATH_PATTERN = /^tests\/browser\/[a-z0-9-]+\.spec\.ts$/;

/** Domain stem aliases mapping source module stems to canonical browser spec stems. */
const DOMAIN_SPEC_HINTS = Object.freeze({
  airstrikes: ["airstrike", "airstrike-preview"],
  almanac: ["almanac-loading", "field-manual-search", "almanac"],
  "almanac-data": [
    "almanac-loading",
    "field-manual-search",
    "field-manual-tactical-flags",
  ],
  audio: ["audio", "war-audio", "voice-announcer"],
  "cable-car": ["alpine-spring"],
  capture: ["building-capture", "territory"],
  clearing: ["bulldozer", "clear-obstacle-message", "hud-geometry-and-modes"],
  "clear-obstacle-button": [
    "hud-geometry-and-modes",
    "bulldozer",
    "clear-obstacle-message",
  ],
  crashes: ["aircraft", "destruction-smoke"],
  drones: ["strike-drones", "drone-flight", "drone-tank-impact"],
  extraction: ["crystal-extractor"],
  flight: ["aircraft", "uav"],
  garrison: ["garrisons"],
  garrisons: ["garrisons"],
  harvesting: ["harvester-cargo", "harvester-traffic", "return-cargo"],
  infiltration: ["thief-waiting"],
  minimap: ["minimap-aspect", "minimap-targeting", "minimap-close-up"],
  "more-orders": ["hud-geometry-and-modes", "hud-layout"],
  navy: ["naval", "naval-roster", "naval-landings", "port"],
  naval: ["naval", "naval-roster", "naval-landings", "port"],
  observation: ["fog-of-war", "live-sight", "observation-tower"],
  objectives: ["territory", "tactical-markers"],
  passengers: ["troop-transport", "naval-landings"],
  "pan-mode": ["hud-geometry-and-modes"],
  "pontoon-button": ["hud-geometry-and-modes", "pontoon-bridgelayer"],
  pontoons: ["pontoon-bridgelayer", "hud-geometry-and-modes"],
  recon: ["recon-drone"],
  "saved-game": ["saved-game", "two-save-slots", "save-checkpoint"],
  serialization: ["saved-game", "replay"],
  settings: ["dialog-layout", "settings-arrow-keys"],
  "settings-dialog": ["dialog-layout", "settings-arrow-keys"],
  smoke: ["smoke-screen"],
  storms: ["storm-beacon"],
  targeting: ["hud-geometry-and-modes", "escape-aiming"],
  "water-body": ["port", "naval"],
  weather: ["rain-weather"],
});

const STOP_TOKENS = new Set([
  "app",
  "apps",
  "bac",
  "commands",
  "content",
  "data",
  "game",
  "index",
  "main",
  "map",
  "maps",
  "model",
  "packages",
  "panel",
  "scene",
  "scenes",
  "shared",
  "simulation",
  "src",
  "state",
  "step",
  "style",
  "styles",
  "system",
  "systems",
  "test",
  "tests",
  "types",
  "ui",
  "unit",
  "units",
  "utils",
  "validation",
  "view",
  "web",
]);

function normalizeRepoPath(rawPath) {
  if (typeof rawPath !== "string") return "";
  const cleaned = rawPath
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "");
  if (!cleaned || cleaned.split("/").includes("..")) return "";
  return cleaned;
}

function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function singularizeToken(token) {
  if (token.length > 4 && token.endsWith("ies")) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.length > 3 && token.endsWith("es") && !token.endsWith("ses")) {
    return token.slice(0, -1);
  }
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
}

function extractStem(repoPath) {
  const base = basename(repoPath);
  return base
    .replace(/\.spec\.[mc]?[jt]sx?$/i, "")
    .replace(/\.test\.[mc]?[jt]sx?$/i, "")
    .replace(/\.[mc]?[jt]sx?$/i, "")
    .replace(/\.css$/i, "")
    .toLowerCase();
}

function tokenizeStem(stem) {
  return stem
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2 && !STOP_TOKENS.has(tok))
    .map(singularizeToken);
}

/**
 * Lists all `*.spec.ts` basenames inside `browserDir` (defaults to `tests/browser`).
 */
export function listAvailableBrowserSpecs(
  browserDir = resolve("tests/browser"),
) {
  return readdirSync(browserDir)
    .filter((name) => name.endsWith(".spec.ts"))
    .sort();
}

function isRuntimeSourcePath(path) {
  if (
    path.endsWith(".test.ts") ||
    path.endsWith(".test.mjs") ||
    path.endsWith(".spec.ts")
  ) {
    return false;
  }
  return (
    path.startsWith("apps/web/") ||
    path.startsWith("packages/simulation/src/") ||
    path.startsWith("packages/content/src/") ||
    path.startsWith("packages/computer-ai/src/") ||
    path.startsWith("packages/shared/src/")
  );
}

function isHudOrUiPath(path) {
  if (!path.startsWith("apps/web/")) return false;
  if (path.endsWith(".test.ts")) return false;
  return (
    path === "apps/web/index.html" ||
    path.startsWith("apps/web/src/styles/") ||
    path.startsWith("apps/web/src/ui/")
  );
}

/**
 * Deterministically maps a set of changed repository paths to a bounded browser
 * verification plan (`<= maxFeatureSpecs` feature specs, default `4`) (#1044).
 */
export function resolveBrowserTestScope(
  changedPaths,
  { availableSpecs, maxFeatureSpecs = 4 } = {},
) {
  if (!Array.isArray(changedPaths)) {
    throw new TypeError("changedPaths must be an array of repository paths");
  }
  if (
    !Number.isInteger(maxFeatureSpecs) ||
    maxFeatureSpecs < 1 ||
    maxFeatureSpecs > 12
  ) {
    throw new RangeError("maxFeatureSpecs must be an integer between 1 and 12");
  }

  const allSpecs = (availableSpecs ?? listAvailableBrowserSpecs())
    .map((s) => basename(normalizeRepoPath(s)))
    .filter((s) => s.endsWith(".spec.ts"));
  const availableSet = new Set(allSpecs);
  const featureCandidates = allSpecs
    .filter((s) => !NON_FEATURE_BROWSER_SPECS.has(s))
    .sort();

  const scores = new Map();
  const bump = (specName, delta) => {
    if (
      !availableSet.has(specName) ||
      NON_FEATURE_BROWSER_SPECS.has(specName)
    ) {
      return;
    }
    scores.set(specName, (scores.get(specName) ?? 0) + delta);
  };

  let runProductionSmoke = false;
  let runHudSuite = false;
  let recommendFullMatch = false;

  const normalizedPaths = [
    ...new Set(changedPaths.map(normalizeRepoPath).filter(Boolean)),
  ];

  for (const path of normalizedPaths) {
    // 1. Direct browser spec modifications
    if (path.startsWith("tests/browser/") && path.endsWith(".spec.ts")) {
      const specBase = basename(path);
      if (
        specBase === "complete-match.spec.ts" ||
        specBase === "full-match.spec.ts"
      ) {
        recommendFullMatch = true;
        runProductionSmoke = true;
      } else if (
        specBase === "production.spec.ts" ||
        specBase === "renderer-support.spec.ts" ||
        specBase === "smoke.spec.ts"
      ) {
        runProductionSmoke = true;
      } else {
        bump(specBase, 1_000);
      }
      continue;
    }

    if (
      path === "playwright.production.config.ts" ||
      path === "playwright.config.ts"
    ) {
      runProductionSmoke = true;
      continue;
    }

    if (!isRuntimeSourcePath(path)) {
      continue;
    }

    runProductionSmoke = true;
    if (isHudOrUiPath(path)) {
      runHudSuite = true;
    }

    const stem = extractStem(path);
    if (!stem || STOP_TOKENS.has(stem)) continue;

    // 2. Explicit domain hints
    const hintedStems = DOMAIN_SPEC_HINTS[stem] ?? [];
    for (const [idx, hinted] of hintedStems.entries()) {
      bump(`${hinted}.spec.ts`, 140 - idx * 10);
    }

    // 3. Exact & singularized stem match against feature specs
    const singularStem = singularizeToken(stem);
    const stemTokens = tokenizeStem(stem);

    for (const specName of featureCandidates) {
      const specStem = extractStem(specName);
      const singularSpecStem = singularizeToken(specStem);
      if (specStem === stem || singularSpecStem === singularStem) {
        bump(specName, 120);
        continue;
      }
      if (
        singularStem.length >= 4 &&
        (specStem.startsWith(`${singularStem}-`) ||
          specStem.endsWith(`-${singularStem}`))
      ) {
        bump(specName, 75);
        continue;
      }
      if (stemTokens.length > 0) {
        const specTokens = new Set(tokenizeStem(specStem));
        let overlap = 0;
        for (const tok of stemTokens) {
          if (specTokens.has(tok)) overlap++;
        }
        if (overlap > 0 && overlap === stemTokens.length) {
          bump(specName, 55);
        } else if (overlap >= 2) {
          bump(specName, 35);
        }
      }
    }
  }

  // Escalate large cross-cutting simulation core changes to recommend full-match soak
  const touchedSimFiles = normalizedPaths.filter((p) =>
    p.startsWith("packages/simulation/src/"),
  );
  if (
    touchedSimFiles.length >= 8 ||
    normalizedPaths.includes("packages/simulation/src/step.ts")
  ) {
    recommendFullMatch = true;
  }

  const rankedFeatureSpecs = [...scores.entries()]
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1] || compareAscii(a[0], b[0]))
    .slice(0, maxFeatureSpecs)
    .map(([specName]) => `tests/browser/${specName}`);

  const recommendedCommands = [];
  if (rankedFeatureSpecs.length > 0) {
    recommendedCommands.push(
      `pnpm test:browser:feature ${rankedFeatureSpecs.join(" ")}`,
    );
  }
  if (runHudSuite) {
    recommendedCommands.push("pnpm test:browser:hud");
  }
  if (runProductionSmoke) {
    recommendedCommands.push("pnpm test:production");
  }
  if (recommendFullMatch) {
    recommendedCommands.push("pnpm test:match");
  }

  return {
    featureSpecs: rankedFeatureSpecs,
    runHudSuite,
    runProductionSmoke,
    recommendFullMatch,
    recommendedCommands,
  };
}

/**
 * Selects at most `maxCiSpecs` safe, non-duplicate feature specs for fast PR CI
 * execution alongside `ui-screenshots` (#1046).
 */
export function resolveCiScopedSpecs(
  changedPaths,
  { availableSpecs, maxCiSpecs = 2 } = {},
) {
  if (!Number.isInteger(maxCiSpecs) || maxCiSpecs < 1 || maxCiSpecs > 6) {
    throw new RangeError("maxCiSpecs must be an integer between 1 and 6");
  }
  const plan = resolveBrowserTestScope(changedPaths, {
    availableSpecs,
    maxFeatureSpecs: Math.min(12, maxCiSpecs + 4),
  });
  return plan.featureSpecs
    .filter(
      (specPath) =>
        !DEFAULT_CI_UI_SCREENSHOT_SPECS.has(specPath) &&
        SAFE_BROWSER_SPEC_PATH_PATTERN.test(specPath),
    )
    .slice(0, maxCiSpecs);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const cliPaths = process.argv.slice(2).filter((arg) => arg !== "--");
  const plan = resolveBrowserTestScope(cliPaths);
  console.log(JSON.stringify(plan, null, 2));
}
