# Branch & Conquer — UI Design System

This document captures Branch & Conquer's current visual baseline, layout proportions, and reusable UI components. Treat specific sizes, colors, and markup as a shared starting point that can evolve through reviewed feature work rather than immutable rules; the enduring behavior goals are visible, accessibly named controls, legal commands, and clean usability at both `1366×768` and `1920×1080`.

## 1. Core Principles

- **Compact desktop RTS ergonomics:** At standard desktop resolutions (`1366×768` and `1920×1080`), the Start Screen and the outer in-game Command Panel (`.sidebar`) stay scroll-free (`scrollHeight <= clientHeight`). When rosters, contextual unit actions, or the production queue grow past their allotted space, bounded internal scrolling keeps those sub-lists usable without pushing `#select-army` or the minimap dock off-screen.
- **No action lists under Headquarters:** Selecting Headquarters displays structure status (portrait, integrity, summary) only. `.order-actions` remains hidden when only HQ is selected.
- **Single home per action (no duplication):** Base-wide actions belong in their centralized command tab (`Infantry`, `Vehicles`, `Support`, `Buildings`, `Abilities`, `Upgrades`) rather than being duplicated in `.order-actions`.
- **Uniform visual identity:** Start Screen, Top Bar, Command Panel, Minimap Dock, and dialogs share the same military olive-charcoal armor surfaces, condensed display typography, and lime/gold tactical accents.
- **Preserve gameplay & accessibility:** UI changes should keep simulation rules, costs, cooldowns, hotkeys, keyboard focus visibility (`:focus-visible`), and ARIA labels/descriptions intact.

## 2. Design Tokens (`apps/web/src/styles/base.css`)

Prefer existing CSS custom properties from `:root` in `apps/web/src/styles/base.css` over ad-hoc colors or dimensions:

| Token                | Value     | Usage                                              |
| :------------------- | :-------- | :------------------------------------------------- |
| `--surface-base`     | `#101815` | Page backdrop                                      |
| `--surface-panel`    | `#17211c` | Primary HUD panel surface                          |
| `--surface-card`     | `#1e241d` | Elevated cards and command tiles                   |
| `--surface-recessed` | `#0c100d` | Telemetry pods, recessed tracks, and inner wells   |
| `--border-panel`     | `#4a5546` | Primary armored panel borders                      |
| `--border-subtle`    | `#364334` | Hairline dividers and recessed frames              |
| `--accent`           | `#c1d990` | Focus outlines and secondary highlights            |
| `--accent-active`    | `#6cf536` | Active tab glow, hover border, primary CTA         |
| `--gold-cost`        | `#f7d665` | Credit values, unit costs, objective accents       |
| `--danger-border`    | `#8a3a2e` | Emergency / destructive actions (e.g., Base Blast) |
| `--danger-accent`    | `#ff7a5c` | Armed/hovered danger state                         |
| `--topbar-height`    | `48px`    | Standard desktop top bar height                    |
| `--radius-sm`        | `3px`     | Compact buttons, badges, queue rows                |
| `--radius-md`        | `4px`     | Cards, command tiles, telemetry pods               |

## 3. Typography

- **Display / Numbers (`--font-display`):** `"Barlow Condensed", Arial, sans-serif` — used for the game wordmark, section headers, selection titles, tile labels, credit/unit/clock readouts, and primary CTAs.
- **Body / Controls (`--font-body`):** `"Barlow", Arial, sans-serif` — used for descriptions, tooltips, settings, and secondary buttons.
- **Numeric stability:** Apply `font-variant-numeric: tabular-nums` on dynamic counters (credits, income, unit cap, match clock, health, queue timers).

## 4. Layout Regions & Proportions

### Top Bar (`.topbar`, `apps/web/src/styles/header.css`)

- **Height:** `48px` baseline desktop height.
- **Hierarchy (left to right):**
  1. Compact brand lockup (`topbarBrand()` from `apps/web/src/ui/brand-logo.ts` — `30×30` crest + single-line `BRANCH & CONQUER`).
  2. Compact operation badge (`.operation`: mode / map name).
  3. Contextual control hint (`#control-hint`, hidden when dismissed).
  4. Telemetry readouts: Credits + income rate, Unit population (`#population`), Match clock (`#match-time`), and Survival wave indicator when active.
  5. Streamlined utility actions (`.top-actions`): uniform `28px`-high `white-space: nowrap` buttons (`Idle Harvesters`, `?`, `♪`, `Pause`).

### Start Screen (`#start-screen`, `apps/web/src/ui/main-menu.ts`)

- Two-column desktop card (`.start-card-wide`, `width: min(820px, 92vw)`):
  - Full brand lockup (`startScreenBrand()`) + header utility icons (`Settings`, `Help`, `Tools`, `Full screen`) + `Take the field.` title.
  - **Left column (Selected Battlefield):** Single real in-game map preview (or live procedural `<canvas>` for Random Map), feature tag, concise summary, and prominent `Change map` button opening the dedicated `<dialog id="map-select-dialog">` modal (or fixed-map notice in Naval Warfare). Random Map seed controls appear directly below the preview when selected.
  - **Right column (Match Setup):** Compact `.start-notices` stack for recovery and `Continue saved match` (with `Manage saves`), clamped so dual notices do not overflow `#909`. Game Mode cards (`Skirmish`, `Survival`, `Naval`, `Sandbox`), Difficulty (or Sandbox opponent) segmented control, `Advanced setup` entry, and a single dynamic primary CTA (`Start skirmish ↗` / …).
  - **Advanced setup** opens `<dialog id="advanced-setup-dialog">` (Skirmish openings + Fog of war). It must not grow the main card height or move Start off-screen; Escape closes and focus returns to `#open-advanced-setup`. Phone mode lives in Settings (device preference), not Advanced.
  - **Help / Tools popovers:** Help keeps `How to play` and `Learn to play` distinct; Tools holds Combat laboratory, Open replay file, and Almanac.
- Fits without scrolling at `1366×768` and `1920×1080` in both the default and Advanced-open states; very small viewports may scroll rather than clipping controls.

### Command Panel (`.sidebar`, `apps/web/src/styles/command-panel.css`)

- **Width:** `308px` default (`336px` at `min-height: 900px`, `260px` at `max-width: 1100px`).
- **Selection Card (`.selection-panel`):** Horizontal `.selection-hero` layout (`76px`/`84px`/`56px` portrait on the left; title, integrity/shield bar, and order summary on the right). Unit-specific `.order-actions` appear only for applicable units/buildings (bounded with internal scrolling when a unit exposes many actions) and stay hidden when only HQ is selected. The card gives up height first, but never below its `.selection-hero` row, which `selection-card-height.ts` measures, so the portrait, name, health and activity stay in view at every window height (#861, `tests/browser/selection-card-height.spec.ts`).
- **Command Tabs (`.production-groups`):**
  - 6-column horizontal icon tab bar (`Infantry`, `Vehicles`, `Support`, `Buildings`, `Abilities`, `Upgrades`), switching the visible grid in place. (Selecting a Port switches to the `Ships` tab.)
  - `#production-active-tab` names the visible category. Selecting a Port activates `Ships`; returning to Headquarters restores the last visible base tab and its label.
  - Every tab body uses the 3-column `.production-group-grid` of `.production-button` cards (`92px` default height, `102px` at `>=900px`, `74px` at `<=899px`), with bounded `max-height` and internal vertical scrolling when a category spans more than two rows.
  - Selecting Headquarters reveals the compact `#build-tunnel` action in the Base production heading beside the batch controls; it must not add a row or reduce the active grid's visible height.
  - Keep `grid-column: 1 / -1` scoped strictly to `.order-actions`, never inside `.production-group-grid`.
- **Production Queue (`#queue`):** Flex-bounded scrollable list (`overflow-y: auto` with positive `min-height`) with one `.queue-item` per unit type. Each row shows the next matching order's queue position, `.queue-thumb` portrait, name, count for repeated orders, progress bar, and ETA. The cancel button removes the newest matching order.
- **Empty-to-populated transition:** Truly empty Selection and Queue states collapse to leave room for the command grid. When a unit or queue item appears, their content returns within the sidebar; the production grid and populated queue retain bounded internal scrolling during category changes, detail hover/focus, and cancellation.
- **Minimap Dock (`.minimap-panel`):** Ordinary non-shrinking flex content (`flex-shrink: 0`) pinned at the bottom of `.sidebar` below `#select-army` and `#select-idle-combat`, allocating ~85% width to `#minimap` alongside `.camera-controls` (`34px` default / `30px` at `<=899px` height) preserving `#zoom-out → #zoom-level → #zoom-in → #fit-map` tab order. Do not alter Fog of War logic in `Minimap.ts`.
- **Battlefield Alerts (`.battlefield-alerts`):** `#base-blast-alert`, `#supply-alert` and `#attack-alert` overlay the battlefield's bottom-right corner, above the control-group row, so showing one never moves or resizes anything in `.sidebar` (#675). The stack is click-through (`pointer-events: none`) except the attack alert's button, which is that alert's whole visible area and centres the camera on its incident (B returns, #752). The alert names the place from headquarters, never tile numbers. Each incident gets its own button, so a click never lands on a newer one, and the button passes the pointer through while a battlefield mouse drag is held (a touch drag needs no pass-through). The stack keeps `12px` text on a near-opaque panel, and covers only the battlefield canvas, never `#home`, `.battlefield-info` or a control group (`tests/browser/battlefield-alerts-layout.spec.ts`). Empty alerts leave the flow but stay in the accessibility tree so their live regions keep announcing.

## 5. Unit Portraits, Icons & Interaction States

- **Portraits:** Units and constructible buildings use a `128×128` 3D hero portrait in `tools/sprite-baker/sheets.js` (`portraits` sheet, rendered via `drawPortrait` in `apps/web/src/art/portraits.ts`), or fall back to their 3D sprite sheet / procedural 2D presentation (`apps/web/src/art/presentation.ts`) for newer constructibles.
- **Abilities & Upgrades:** Non-unit command cards inside `Abilities` or `Upgrades` use multi-tone tactical SVG artwork inside `.unit-symbol` matching the scale and drop-shadow of unit portraits.
- **Card structure:** Every `.production-button` contains:
  1. Optional top-right `<kbd class="unit-hotkey">` or inside-corner badge (`top: 3px; right: 3px`, avoiding negative offsets that clip under `overflow: hidden`).
  2. `.unit-symbol` visual (`<canvas>` or `<svg>`).
  3. `<strong>` 1–2 line title over a bottom dark gradient scrim, inset from the tile edges so neighbouring titles never read as one line. Show the name only; the tab already names the action (a Buildings tile shows "Iron Dome", with a visually hidden `.build-verb` keeping the accessible name "Build Iron Dome").
  4. `.unit-meta` footer bar (cost/stock on left, build/charge time on right), at least `11px`.
- **Grid height:** The queue's spare reservation shrinks first (never below `48px`) before the grid scrolls internally. When the window is too short for the full tier (about 900–1070 px tall), the grid then shows fewer rows, down to one whole row, and the item details keep two lines (#861). At `1366×768` and `1920×1080`, with nothing selected, each Buildings tile's title, cost and time are whole and readable once the tile is scrolled into view (`tests/browser/build-tile-labels.spec.ts`). Known limits:
  - Not every row fits without scrolling (the Buildings tab now has 7 tiles in 3 rows) (#666).
- **States:**
  - Hover / focus-visible: `#6cf536` lime border glow (or `#ff7a5c` crimson for danger actions).
  - Active targeting / placement: `.active` class + `aria-pressed="true"`.
  - Unaffordable: `.no-credits` tinted cost (`#f28e72`), disabled with `title` and `aria-description` explaining why, plus detail line in `#production-detail`.

## 6. Reusable Components

Before creating new markup or CSS, reuse these existing building blocks:

- `apps/web/src/ui/brand-logo.ts` — `topbarBrand()`, `startScreenBrand()`.
- `apps/web/src/ui/production-buttons.ts` — `.production-group`, `.production-group-toggle`, `.production-group-grid`, `.production-button`.
- `apps/web/src/art/portraits.ts` — `drawPortrait()` (auto-fitted canvas portraits shared by Selection, Production, Queue, and Almanac).
- `apps/web/src/ui/settings-dialog.ts` — `.setting-row`, `.setting-choices`, `openPausingDialog()`.
- `apps/web/src/styles/header.css` — `.topbar-telemetry`, `.small-button`, `.icon-button`.

If a new component is required, build it using the tokens in `apps/web/src/styles/base.css` and document it here.

- `apps/web/src/ui/laboratory.ts` + `styles/laboratory.css` — combat laboratory squad picker: a `<dialog>` with two recessed `.laboratory-side` columns (blue/red), removable `.laboratory-squad` chips and `.small-button` add buttons with `--gold-cost` prices; single primary `Fight` CTA.
- `apps/web/src/ui/unit-type-filter.ts` — `#unit-type-filter` / `.unit-type-filter` inside the selection card (`command-panel.css` + `responsive.css`): recessed type-count chip strip (`.unit-type-filter-actions` with bounded scroll and `.unit-type-restore`) shown only for mixed multi-type squads (`--surface-recessed`, `--surface-card`, `--accent-active`).

## 7. Verification & Visual Review

### Existing Focused Tests

Cover new UI behavior and regressions by extending relevant focused tests rather than adding duplicate general UI tours:

- `tests/unit/production-groups.test.ts` — unit tab grouping and category coverage.
- `tests/browser/hud-layout.spec.ts` — sidebar fold geometry, populated 5/5 queue and `#select-army` clearance above `.minimap-panel`, and native `Tab` focus visibility.
- `tests/browser/production-menu.spec.ts` & `tests/browser/dialog-layout.spec.ts` — command tab interactions, detail text, and dialog/start-screen fit.

### Human Visual Review (for UI-impacting PRs)

- Capture and inspect `1366×768` and `1920×1080` screenshots showing the changed UI states.
- Verify portrait legibility, contrast, alignment, and absence of clipping or overlapping controls.
- Do a quick manual browser playtest verifying mouse clicks, keyboard `Tab`/`Shift+Tab` focus visibility, and responsive behavior.
