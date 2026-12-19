import type Phaser from "phaser";
import type { BuildingKind, GameState, ObjectiveSpec } from "@bac/shared";
import { OBJECTIVE_RULES } from "@bac/content";
import {
  authorizedBuildTiles,
  objectiveCaptureTiles,
  objectivePhase,
  objectivesEnabled,
} from "@bac/simulation";
import { TEAM_COLORS } from "../art/entity-textures";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";

const NEUTRAL_COLOR = 0x94a3b8;
const CONTESTED_AMBER = 0xf59e0b;
const BUILD_ZONE_COLOR = 0x38bdf8;
const TEAM_HEX = [
  parseInt(TEAM_COLORS[0].slice(1), 16),
  parseInt(TEAM_COLORS[1].slice(1), 16),
] as const;

const CONTOUR_DEPTH = 2.4;
const MARKER_DEPTH = 9200;

/**
 * Draws a clean chamfered perimeter contour around a tile set without interior
 * grid lines, softening harsh 90-degree tile corners while strictly honoring
 * water, rock, and cliff boundaries.
 */
function strokeTilePerimeter(
  g: Phaser.GameObjects.Graphics,
  tiles: ReadonlySet<number> | Uint8Array,
  width: number,
  height: number,
  color: number,
  alpha: number,
  lineWidth: number,
): void {
  const has =
    tiles instanceof Uint8Array
      ? (x: number, y: number) =>
          x >= 0 &&
          y >= 0 &&
          x < width &&
          y < height &&
          tiles[y * width + x] === 1
      : (x: number, y: number) =>
          x >= 0 &&
          y >= 0 &&
          x < width &&
          y < height &&
          tiles.has(y * width + x);

  g.lineStyle(lineWidth, color, alpha);
  const t = TILE_PIXELS;
  const c = Math.round(t * 0.22);

  const visit = (x: number, y: number) => {
    const px = x * t;
    const py = y * t;
    const n = !has(x, y - 1);
    const s = !has(x, y + 1);
    const w = !has(x - 1, y);
    const e = !has(x + 1, y);

    if (n) g.lineBetween(px + (w ? c : 0), py, px + t - (e ? c : 0), py);
    if (s)
      g.lineBetween(px + (w ? c : 0), py + t, px + t - (e ? c : 0), py + t);
    if (w) g.lineBetween(px, py + (n ? c : 0), px, py + t - (s ? c : 0));
    if (e)
      g.lineBetween(px + t, py + (n ? c : 0), px + t, py + t - (s ? c : 0));

    // Soft chamfered outer corners
    if (n && w) g.lineBetween(px, py + c, px + c, py);
    if (n && e) g.lineBetween(px + t - c, py, px + t, py + c);
    if (s && w) g.lineBetween(px, py + t - c, px + c, py + t);
    if (s && e) g.lineBetween(px + t - c, py + t, px + t, py + t - c);
  };

  if (tiles instanceof Uint8Array) {
    for (let i = 0; i < tiles.length; i++) {
      if (tiles[i] === 1) visit(i % width, Math.floor(i / width));
    }
  } else {
    for (const idx of tiles) visit(idx % width, Math.floor(idx / width));
  }
}

/**
 * Renders Strategic Objective Control on the battlefield:
 * - Subtle terrain-clipped capture perimeter contours (no tile wash or grid)
 * - Grounded flagpole/pad markers with progress-scaled pennant
 * - Non-color-only shape badges (diamond / circle / hex) + radial progress arc
 * - Contextual build-zone highlight shown ONLY during building placement
 */
export class ObjectiveRenderer {
  private readonly contours: Phaser.GameObjects.Graphics;
  private readonly markers: Phaser.GameObjects.Graphics;
  private readonly labels = new Map<string, Phaser.GameObjects.Text>();

  constructor(private readonly scene: Phaser.Scene) {
    this.contours = scene.add.graphics().setDepth(CONTOUR_DEPTH);
    this.markers = scene.add.graphics().setDepth(MARKER_DEPTH);
  }

  render(
    state: GameState,
    placingKind: BuildingKind | null,
    reducedMotion: boolean,
  ): void {
    this.contours.clear();
    this.markers.clear();

    const { width, height } = state.map;

    // 1. Contextual legal build-zone overlay ONLY while placing a building
    // (works on BOTH objective-enabled and zero-objective maps!).
    if (placingKind) {
      const authorized = authorizedBuildTiles(state, 0, placingKind);
      const t = TILE_PIXELS;
      this.contours.fillStyle(BUILD_ZONE_COLOR, 0.08);
      for (let i = 0; i < authorized.length; i++) {
        if (authorized[i] !== 1) continue;
        const x = (i % width) * t;
        const y = Math.floor(i / width) * t;
        this.contours.fillRect(x, y, t, t);
      }
      strokeTilePerimeter(
        this.contours,
        authorized,
        width,
        height,
        BUILD_ZONE_COLOR,
        0.55,
        2,
      );
    }

    if (!objectivesEnabled(state)) {
      this.hideLabels();
      return;
    }

    const specs = state.map.objectives!;
    const objs = state.objectives!;
    const now = this.scene.time.now;
    const pulse = reducedMotion
      ? 0.75
      : 0.55 + 0.35 * Math.sin((now / 900) * Math.PI * 2);

    const seenIds = new Set<string>();
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]!;
      const obj = objs[i];
      if (!obj) continue;
      seenIds.add(spec.id);

      const phase = objectivePhase(obj);
      const ratio = obj.progress / OBJECTIVE_RULES.captureMax;
      const baseColor =
        obj.owner !== null
          ? TEAM_HEX[obj.owner]
          : obj.progressPlayer !== null && obj.progress > 0
            ? TEAM_HEX[obj.progressPlayer]
            : NEUTRAL_COLOR;

      // 2. Subtle terrain-clipped capture contour (never crosses water/cliffs).
      const captureTiles = objectiveCaptureTiles(state, spec);
      const active =
        phase === "capturing" ||
        phase === "neutralizing" ||
        phase === "contested";
      const contourColor = phase === "contested" ? CONTESTED_AMBER : baseColor;
      const contourAlpha = active ? 0.58 : 0.3;
      strokeTilePerimeter(
        this.contours,
        captureTiles,
        width,
        height,
        contourColor,
        contourAlpha,
        active ? 2 : 1.5,
      );

      // 3. Grounded outpost pad + flagpole mast at anchor center.
      const sx = spec.x * scale;
      const sy = spec.y * scale;
      this.contours.fillStyle(0x0f172a, 0.55);
      this.contours.fillCircle(sx, sy, 12);
      this.contours.lineStyle(2, contourColor, 0.85);
      this.contours.strokeCircle(sx, sy, 12);

      // Flagpole + raised pennant proportional to capture progress.
      const poleHeight = 22;
      this.markers.lineStyle(2, 0xe2e8f0, 0.9);
      this.markers.lineBetween(sx, sy, sx, sy - poleHeight);
      const flagHeight = Math.max(4, Math.round(ratio * (poleHeight - 6)));
      const flagY = sy - flagHeight - 4;
      const flagColor =
        obj.owner !== null
          ? TEAM_HEX[obj.owner]
          : obj.progressPlayer !== null && obj.progress > 0
            ? TEAM_HEX[obj.progressPlayer]
            : NEUTRAL_COLOR;
      this.markers.fillStyle(flagColor, 0.95);
      this.markers.fillTriangle(
        sx + 1,
        flagY - 5,
        sx + 13,
        flagY - 2,
        sx + 1,
        flagY + 2,
      );

      // 4. Compact floating shape badge (non-color-only ownership + progress arc).
      const bx = sx;
      const by = sy - poleHeight - 14;
      const r = 11;
      this.drawBadgeShape(bx, by, r, obj.owner, baseColor);

      if (phase === "contested") {
        // Split Blue / Red lock ring.
        this.markers.lineStyle(3, TEAM_HEX[0], pulse);
        this.markers.beginPath();
        this.markers.arc(bx, by, r + 4, -Math.PI / 2, Math.PI / 2, false);
        this.markers.strokePath();
        this.markers.lineStyle(3, TEAM_HEX[1], pulse);
        this.markers.beginPath();
        this.markers.arc(bx, by, r + 4, Math.PI / 2, (Math.PI * 3) / 2, false);
        this.markers.strokePath();
      } else if (ratio > 0 && ratio < 1) {
        // Clean radial progress arc.
        const arcColor =
          phase === "neutralizing"
            ? CONTESTED_AMBER
            : obj.progressPlayer !== null
              ? TEAM_HEX[obj.progressPlayer]
              : baseColor;
        this.markers.lineStyle(3, 0x0f172a, 0.7);
        this.markers.strokeCircle(bx, by, r + 4);
        this.markers.lineStyle(3, arcColor, 0.95);
        this.markers.beginPath();
        this.markers.arc(
          bx,
          by,
          r + 4,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * ratio,
          false,
        );
        this.markers.strokePath();
      }

      this.updateLabel(spec, bx, by);
    }

    for (const [id, text] of this.labels) {
      if (!seenIds.has(id)) {
        text.destroy();
        this.labels.delete(id);
      }
    }
  }

  private drawBadgeShape(
    cx: number,
    cy: number,
    r: number,
    owner: 0 | 1 | null,
    color: number,
  ): void {
    this.markers.fillStyle(0x0f172a, 0.9);
    this.markers.lineStyle(2, color, 0.95);
    if (owner === null) {
      // Neutral = Diamond
      const pts = [
        { x: cx, y: cy - r - 2 },
        { x: cx + r + 2, y: cy },
        { x: cx, y: cy + r + 2 },
        { x: cx - r - 2, y: cy },
      ];
      this.markers.fillPoints(pts as Phaser.Math.Vector2[], true);
      this.markers.strokePoints(pts as Phaser.Math.Vector2[], true);
    } else if (owner === 0) {
      // Friendly Blue = Circle / Shield
      this.markers.fillCircle(cx, cy, r);
      this.markers.strokeCircle(cx, cy, r);
    } else {
      // Enemy Red = Hexagon
      const pts: { x: number; y: number }[] = [];
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k - Math.PI / 6;
        pts.push({
          x: cx + Math.cos(a) * (r + 1),
          y: cy + Math.sin(a) * (r + 1),
        });
      }
      this.markers.fillPoints(pts as Phaser.Math.Vector2[], true);
      this.markers.strokePoints(pts as Phaser.Math.Vector2[], true);
    }
  }

  private updateLabel(spec: ObjectiveSpec, x: number, y: number): void {
    let label = this.labels.get(spec.id);
    if (!label) {
      label = this.scene.add
        .text(x, y, spec.label, {
          fontFamily: "system-ui, -apple-system, sans-serif",
          fontSize: "12px",
          fontStyle: "bold",
          color: "#f8fafc",
        })
        .setOrigin(0.5)
        .setDepth(MARKER_DEPTH + 1);
      this.labels.set(spec.id, label);
    }
    label.setPosition(x, y).setVisible(true);
  }

  private hideLabels(): void {
    for (const text of this.labels.values()) text.setVisible(false);
  }

  reset(): void {
    this.contours.clear();
    this.markers.clear();
    for (const text of this.labels.values()) text.destroy();
    this.labels.clear();
  }
}
