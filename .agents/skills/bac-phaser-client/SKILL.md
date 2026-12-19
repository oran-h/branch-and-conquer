---
name: bac-phaser-client
description: >-
  Use when editing Phaser 4 scenes, camera controls, pointer/keyboard input,
  entity rendering, effects, or WebGL lifecycle in Branch & Conquer apps/web.
  Bridges the 28 official Phaser 4 skills bundled in node_modules.
license: MIT
compatibility: "Branch & Conquer (Phaser 4.2.1, WebGL-only, TypeScript)"
allowed-tools: "Read Grep Glob Bash(pnpm test:web) Bash(pnpm build)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "phaser"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,docs/architecture.md,docs/decisions/002-module-boundaries.md,docs/decisions/004-webgl-browser-support.md"
  bac_triggers_paths: "apps/web/src/game/,apps/web/src/rendering/,apps/web/src/camera/,apps/web/src/input/,apps/web/src/soundscape/"
  bac_triggers_surfaces: "ui_input_modes_and_focus"
  bac_specialist_role: "ui_input"
---

# Phaser 4 Client Architecture & Bundled Skills Bridge

## Reuse Bundled Phaser 4 Official Skills First

Before guessing Phaser 4 APIs, consult the relevant bundled `SKILL.md` shipped directly with `phaser@4.2.1` under `node_modules/phaser/skills/`:

- Lifecycle & orchestration: `scenes/SKILL.md`, `game-setup-and-config/SKILL.md`, `events-system/SKILL.md`
- Viewport, camera & input: `cameras/SKILL.md`, `input-keyboard-mouse-touch/SKILL.md`, `scale-and-responsive/SKILL.md`
- Rendering & effects: `sprites-and-images/SKILL.md`, `render-textures/SKILL.md`, `particles/SKILL.md`, `tweens/SKILL.md`, `graphics-and-shapes/SKILL.md`
- Migration & new APIs: `v3-to-v4-migration/SKILL.md`, `v4-new-features/SKILL.md`

## Branch & Conquer Client Invariants

1. **Presentation Only (Zero Authoritative State):** `apps/web` renders `observe(state, player)` and interpolates simulation positions; never let Phaser animations, camera state, selection, or frame delta alter simulation outcomes.
2. **WebGL-Only Contract (ADR 004):** Do not add a Phaser Canvas battlefield fallback. Preserve the accessible disabled-WebGL explanation and full-page keyboard Retry path on startup.
3. **Complete Input & Mode Exit Matrix:** Trace held mouse/touch drags, pan mode, and armed targeting modes across every exit path (`Escape`, hotkey switch, toggle button, `Pause`, selection change, `pointercancel`, `touchend`, scene `shutdown`). Register exclusive targeting modes in the shared registry—never keep isolated private armed booleans.
4. **Deterministic Teardown:** Clean up every Phaser scene event listener, DOM listener, audio tail (`soundscape/match-audio.ts`), and dynamic texture on `shutdown`/`destroy`.

## Verification

- `pnpm test:web`
- `pnpm build`
- `pnpm test:production`
