import type Phaser from "phaser";
import type { Entity, GameState } from "@bac/shared";
import { altitudeOf, PRESENTATION } from "../art/presentation";
import { WORLD_TO_SCREEN as scale } from "./metrics";

export interface OrderOverlayContext {
  readonly selectedCount: number;
  readonly entityById: ReadonlyMap<number, Entity>;
  readonly drawnPins: Set<string>;
  readonly drawnReticles: Set<number>;
  readonly drawnPatrols: Set<string>;
}

/** Scales line opacity down smoothly as selection size grows so large armies stay readable. */
export function orderLineAlpha(selectedCount: number): {
  primary: number;
  secondary: number;
} {
  if (selectedCount <= 3) return { primary: 0.36, secondary: 0.54 };
  if (selectedCount <= 10) return { primary: 0.22, secondary: 0.36 };
  return { primary: 0.13, secondary: 0.24 };
}

export function createOrderOverlayContext(
  state: Readonly<GameState>,
  selectedCount: number,
): OrderOverlayContext {
  const entityById = new Map<number, Entity>();
  for (const e of state.entities) entityById.set(e.id, e);
  return {
    selectedCount,
    entityById,
    drawnPins: new Set(),
    drawnReticles: new Set(),
    drawnPatrols: new Set(),
  };
}

/** Draws four subtle amber-gold anchor ticks around a unit holding position. */
export function drawHoldAnchor(
  g: Phaser.GameObjects.Graphics,
  x: number,
  ringY: number,
  radius: number,
): void {
  const rx = radius + 3;
  const ry = radius * 0.45 + 2;
  g.lineStyle(1.8, 0xf2c96b, 0.92);
  // Four short cardinal anchor ticks framing the selection ring without hiding the unit.
  g.lineBetween(x - rx - 3, ringY, x - rx + 2, ringY);
  g.lineBetween(x + rx - 2, ringY, x + rx + 3, ringY);
  g.lineBetween(x, ringY - ry - 2, x, ringY - ry + 2);
  g.lineBetween(x, ringY + ry - 2, x, ringY + ry + 2);
}

/** Draws a dashed segment between two screen points. */
function drawDashedLine(
  g: Phaser.GameObjects.Graphics,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  dash = 6,
  gap = 5,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return;
  const ux = dx / dist;
  const uy = dy / dist;
  for (let d = 0; d < dist; d += dash + gap) {
    const end = Math.min(dist, d + dash);
    g.lineBetween(x0 + ux * d, y0 + uy * d, x0 + ux * end, y0 + uy * end);
  }
}

/** Draws a small directional chevron at `(cx, cy)` pointing along `(dx, dy)`. */
function drawChevron(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  angle: number,
  size: number,
): void {
  const spread = 2.45;
  g.lineBetween(
    cx + Math.cos(angle) * size,
    cy + Math.sin(angle) * size,
    cx + Math.cos(angle + spread) * size,
    cy + Math.sin(angle + spread) * size,
  );
  g.lineBetween(
    cx + Math.cos(angle) * size,
    cy + Math.sin(angle) * size,
    cx + Math.cos(angle - spread) * size,
    cy + Math.sin(angle - spread) * size,
  );
}

/**
 * Draws order lines, deduplicated destination pins, patrol tracks, and
 * FoW-safe observed attack target reticles for one selected unit.
 */
export function drawSelectedOrderOverlay(
  g: Phaser.GameObjects.Graphics,
  entity: Entity,
  x: number,
  y: number,
  lift: number,
  ctx: OrderOverlayContext,
): void {
  const { primary, secondary } = orderLineAlpha(ctx.selectedCount);
  const startY = y - lift;

  if (entity.order.type === "move" || entity.order.type === "attack-move") {
    let prevX = entity.order.destination.x * scale;
    let prevY = entity.order.destination.y * scale;
    const activeColor =
      entity.order.type === "attack-move" ? 0xf4976c : 0xbad787;
    g.lineStyle(1.1, activeColor, primary);
    g.lineBetween(x, startY, prevX, prevY);

    const pinKey = `${entity.order.type}:${Math.round(prevX / 8)},${Math.round(prevY / 8)}`;
    const waypoints = entity.waypoints ?? [];
    if (!ctx.drawnPins.has(pinKey)) {
      ctx.drawnPins.add(pinKey);
      g.fillStyle(activeColor, waypoints.length ? 0.55 : 0.72);
      g.fillCircle(prevX, prevY, 2.5);
      if (!waypoints.length) {
        g.lineStyle(1, activeColor, 0.55);
        g.strokeCircle(prevX, prevY, 4.5);
      }
    }

    for (const wp of waypoints) {
      const wx = wp.destination.x * scale;
      const wy = wp.destination.y * scale;
      const wpColor = wp.type === "attack-move" ? 0xf4976c : 0xbad787;
      g.lineStyle(1.2, wpColor, secondary);
      g.lineBetween(prevX, prevY, wx, wy);
      const wpKey = `wp:${wp.type}:${Math.round(wx / 8)},${Math.round(wy / 8)}`;
      if (!ctx.drawnPins.has(wpKey)) {
        ctx.drawnPins.add(wpKey);
        g.fillStyle(wpColor, 0.8);
        g.fillCircle(wx, wy, 2.5);
        g.lineStyle(1, 0x0b1410, 0.7);
        g.strokeCircle(wx, wy, 3.5);
      }
      prevX = wx;
      prevY = wy;
    }
    return;
  }

  if (entity.order.type === "patrol") {
    const ox = entity.order.origin.x * scale;
    const oy = entity.order.origin.y * scale;
    const dx = entity.order.destination.x * scale;
    const dy = entity.order.destination.y * scale;
    const activeX = entity.order.returning ? ox : dx;
    const activeY = entity.order.returning ? oy : dy;

    // Subtle leg from unit to its current patrol endpoint
    g.lineStyle(1, 0x7dd3fc, primary);
    g.lineBetween(x, startY, activeX, activeY);

    // Deduplicated two-way patrol route track with direction chevron
    const routeKey = `${Math.round(ox / 10)},${Math.round(oy / 10)}:${Math.round(dx / 10)},${Math.round(dy / 10)}`;
    if (!ctx.drawnPatrols.has(routeKey)) {
      ctx.drawnPatrols.add(routeKey);
      g.lineStyle(1.4, 0x7dd3fc, secondary);
      drawDashedLine(g, ox, oy, dx, dy, 6, 4);
      const midX = (ox + dx) / 2;
      const midY = (oy + dy) / 2;
      const angle = entity.order.returning
        ? Math.atan2(oy - dy, ox - dx)
        : Math.atan2(dy - oy, dx - ox);
      g.lineStyle(1.5, 0xbbe8ff, 0.85);
      drawChevron(g, midX, midY, angle, 5);
      g.fillStyle(0x7dd3fc, 0.85);
      g.fillCircle(ox, oy, 2.8);
      g.fillCircle(dx, dy, 2.8);
      g.lineStyle(1, 0x0b1410, 0.7);
      g.strokeCircle(ox, oy, 3.8);
      g.strokeCircle(dx, dy, 3.8);
    }
    return;
  }

  if (entity.order.type === "attack") {
    // Strictly look up target in observed state entities — never reveal hidden enemies.
    const target = ctx.entityById.get(entity.order.targetId);
    if (!target || target.health <= 0 || target.tunnel) return;
    const tx = target.x * scale;
    const ty = target.y * scale - altitudeOf(target.kind);
    g.lineStyle(1.1, 0xf87171, primary);
    g.lineBetween(x, startY, tx, ty);

    if (!ctx.drawnReticles.has(target.id)) {
      ctx.drawnReticles.add(target.id);
      const r = Math.max(10, PRESENTATION[target.kind].selectionRadius * 0.72);
      g.lineStyle(1.5, 0xf87171, 0.82);
      g.strokeCircle(tx, ty, r);
      const tick = 4;
      g.lineBetween(tx - r - tick, ty, tx - r + 2, ty);
      g.lineBetween(tx + r - 2, ty, tx + r + tick, ty);
      g.lineBetween(tx, ty - r - tick, tx, ty - r + 2);
      g.lineBetween(tx, ty + r - 2, tx, ty + r + tick);
    }
  }
}
