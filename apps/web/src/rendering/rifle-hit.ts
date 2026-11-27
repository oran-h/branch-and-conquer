import type Phaser from "phaser";
import type { BattleEvent } from "@bac/shared";
import { PRESENTATION } from "../art/presentation";

const HIT_TICKS = 5;

interface RifleHit {
  event: BattleEvent;
  material: "infantry" | "armor" | "shield" | "broken";
  fade: number;
  angle: number;
  radius: number;
  shieldBreakTick?: number;
}

export function activeRifleHits(
  events: readonly BattleEvent[],
  tick: number,
): Map<number, RifleHit> {
  const hits = new Map<number, RifleHit>();
  for (const event of events) {
    const hit = event.hit;
    const age = tick - event.tick;
    if (
      event.type !== "shot" ||
      !hit ||
      age < 0 ||
      age >= HIT_TICKS ||
      PRESENTATION[hit.shooterKind].tracer
    )
      continue;
    const infantry =
      hit.targetKind === "soldier" ||
      hit.targetKind === "shielded-sentinel" ||
      hit.targetKind === "medic" ||
      hit.targetKind === "machine-gunner";
    const material =
      hit.shield === "broken"
        ? "broken"
        : hit.shield === "absorbed"
          ? "shield"
          : infantry
            ? "infantry"
            : "armor";
    hits.set(hit.targetId, {
      event,
      material,
      fade: 1 - age / HIT_TICKS,
      angle: Math.atan2(event.to.y - event.from.y, event.to.x - event.from.x),
      radius: PRESENTATION[hit.targetKind].selectionRadius,
      shieldBreakTick:
        material === "broken"
          ? event.tick
          : hits.get(hit.targetId)?.shieldBreakTick,
    });
  }
  return hits;
}

export function recoil(hit: RifleHit, reduced: boolean): number {
  return !reduced && hit.material === "infantry" ? 3.5 * hit.fade : 0;
}

export function drawRifleHit(
  g: Pick<Phaser.GameObjects.Graphics, "lineStyle" | "lineBetween">,
  x: number,
  y: number,
  hit: RifleHit,
  reduced: boolean,
): void {
  const { material, fade, angle, radius } = hit;
  // The existing segmented shield-break octagon owns this transition.
  if (material === "broken") return;
  if (material === "shield") {
    const face = angle + Math.PI;
    const cy = y + radius * 0.35;
    const rx = (radius + 2) * 0.95,
      ry = (radius + 2) * 0.55;
    g.lineStyle(2.7, 0xa7f5ff, fade);
    const point = (a: number) => ({
      x: x + rx * Math.cos(a),
      y: cy + ry * Math.sin(a),
    });
    const a = point(face - 0.62),
      b = point(face),
      c = point(face + 0.62);
    g.lineBetween(a.x, a.y, b.x, b.y);
    g.lineBetween(b.x, b.y, c.x, c.y);
    return;
  }
  const cy = y - (material === "infantry" ? 13 : 10);
  const spread = reduced ? 0 : (1 - fade) * 4;
  if (material === "armor") {
    g.lineStyle(2.2, 0xffdf85, fade);
    for (const offset of [-0.52, 0.52]) {
      const dx = Math.cos(angle + offset),
        dy = Math.sin(angle + offset);
      g.lineBetween(
        x + dx * (3 + spread),
        cy + dy * (3 + spread),
        x + dx * (10 + spread),
        cy + dy * (10 + spread),
      );
    }
  } else {
    g.lineStyle(2, 0xfff4cf, fade);
    g.lineBetween(x - 4, cy - 2, x, cy + 2);
    g.lineBetween(x, cy + 2, x + 4, cy - 2);
  }
}
