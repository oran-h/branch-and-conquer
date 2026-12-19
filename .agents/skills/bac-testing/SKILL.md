---
name: bac-testing
description: >-
  Use when designing, running, or debugging Vitest simulation/unit tests,
  Playwright browser specs, or complete-match verification in Branch & Conquer.
  Bridges bundled Playwright skills and project test-budget policy.
license: MIT
compatibility: "Branch & Conquer (Vitest 5.1, Playwright 1.56+, Node 24)"
allowed-tools: "Read Grep Glob Bash(pnpm test:*) Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "testing"
  status: "active"
  applies_from_pr: "528"
  ssot_docs: "AGENTS.md,docs/testing.md,docs/collaboration.md"
  bac_triggers_paths: "packages/testing/,tests/,vitest.config.ts,playwright"
  bac_triggers_surfaces: "test_quality_and_determinism"
  bac_specialist_role: "standards_tests"
---

# Testing Strategy, Verification Matrix & Playwright Bridge

## Reuse Bundled Playwright Skills

For interactive browser debugging, tracing, or Playwright CLI workflows, consult the bundled skills shipped in `node_modules/playwright-core/lib/tools/skills/`:

- `playwright-cli/SKILL.md`
- `playwright-trace/SKILL.md`
- `playwright-component-testing/SKILL.md`

## Command Selection Matrix

- `pnpm check`: Required baseline gate (typecheck, ESLint, Prettier, full Vitest suite, production build).
- `pnpm test:sim` / `pnpm test:web`: Fast focused Vitest projects during iteration (`vitest.config.ts`).
- `pnpm art:verify`: Verifies art registry and PBR asset contracts (also included in `pnpm test`).
- `pnpm test:production`: Required after `pnpm build` for bundled WebGL, native controls, and disabled-WebGL recovery at `1366x768` and `1920x1080`.
- `pnpm test:browser:hud`: Targeted HUD, production menu, dialog, patrol, and building browser specs.
- `pnpm test:match`: Accelerated full-match browser check when economy, combat, navigation, or victory paths change.

## Test Quality Invariants

1. **Bug-Reproducing Regressions:** For every fix, write a deterministic test that fails before the fix and passes after. Test both owners (`0` and `1`) and negative rejection controls.
2. **Real Contracts Over Fragile Mocks:** Assert physical/behavioral invariants (credits, distances, `hashState`, legal commands, observed state) rather than mocking away shared pools or coupling to narrow private helpers.
3. **Bounded Runtime Policy:** Respect the 10-second Vitest case limit and 600-second combined browser budget (`docs/testing.md`). Never add redundant multi-minute whole-match loops or low-signal test bloat.
4. **Honest Revision Accounting:** Never claim checks that were not run on the current revision; never hide failures behind screenshot-only CSS or weakened assertions.
