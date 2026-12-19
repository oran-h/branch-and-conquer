---
name: bac-visual-validation
description: >-
  Use when modifying HUD panels, Start Screen, dialogs, CSS layout, keyboard
  focus, ARIA labels, or capturing 1366x768 and 1920x1080 visual verification
  in Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (Playwright, Desktop 1366x768 & 1920x1080)"
allowed-tools: "Read Grep Glob Bash(pnpm test:browser:hud) Bash(pnpm test:production)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "visual-validation"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,docs/ui-design-system.md,docs/testing.md"
  bac_triggers_paths: "apps/web/src/ui/,apps/web/src/styles/,tests/browser/"
  bac_triggers_surfaces: "ui_input_modes_and_focus"
  bac_specialist_role: "ui_input"
---

# UI Layout, Accessibility & Visual Validation

## Non-Negotiable Desktop Layout & A11y Invariants

1. **Scroll-Free Outer Desktop Chrome (`1366x768` & `1920x1080`):** Keep `#start-screen` and `.sidebar` free of outer scrollbars (`scrollHeight <= clientHeight`). Use bounded internal scrolling inside sub-lists (production grid, `#queue`, `.order-actions`) so `#select-army` and `.minimap-panel` stay visible.
2. **Prevent Inner Clipping & Zero-Height Collapse:** At `768px` height, verify expanded disclosures (`#more-orders`, `.start-notices`, `#recovery-note`) never clip `.production-button` rows or collapse flex notices (`flex-shrink > 0` + `overflow: hidden`) to `0px`. Keep `.topbar` width `<= 1366px`.
3. **Reusable Components & Structural Contracts:** Reuse tokens from `apps/web/src/styles/base.css` and existing controls (`.production-button`, `.production-group`, `drawPortrait`, `brand-logo.ts`, `settings-dialog.ts`). Keep `.order-actions` hidden when only Headquarters is selected, and keep `grid-column: 1 / -1` outside `.production-group-grid`.
4. **Keyboard Focus, ARIA & Async Race Safety:** Closing any modal, popover, or disclosure while `document.activeElement` is inside must restore `.focus()` to its trigger control. Avoid duplicate DOM/ARIA IDs and key-hint pollution in accessible names. Periodic polling must never discard a synchronously started match.

## Visual & Manual Verification Protocol

- Run targeted browser specs (`tests/browser/hud-layout.spec.ts`, `tests/browser/production-menu.spec.ts`, `tests/browser/dialog-layout.spec.ts`, `tests/browser/selection-card-height.spec.ts`, `tests/browser/battlefield-alerts-layout.spec.ts`).
- Capture and directly inspect real screenshots at both `1366x768` and `1920x1080` (default state plus opened dialogs/disclosures). Never commit ad-hoc screenshot dumps into the PR branch.
- Verify interactive mouse clicks and `Tab`/`Shift+Tab` `:focus-visible` traversal in a real browser session (`pnpm dev`).
