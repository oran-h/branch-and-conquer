import type Phaser from "phaser";
import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS, HEALERS } from "@bac/content";
import { WORLD_TO_SCREEN as scale } from "./metrics";

const HEAL_GREEN = 0x8dffb0;
const PLUS_LIGHT = 0xe9ffef;
/** Plus signs scattered inside each pulse. */
const PLUSES = 9;

let reducedMotion: MediaQueryList | undefined;
/** Read once and kept live; only healers on screen ever ask. */
function prefersReducedMotion(): boolean {
  reducedMotion ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  return reducedMotion.matches;
}

/** Deterministic 0..1 noise, so a pulse's plus signs stay put while it fades. */
function noise(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Each heal pulse (every shot, and every treatment between fights) flashes
 * the healer's heal radius: brightest at the pulse, then fading until the
 * next one, with plus signs rising inside the circle. It is drawn on the
 * ground layer, under units.
 */
export function drawHealAura(
  ground: Phaser.GameObjects.Graphics,
  state: GameState,
  entity: Entity,
  x: number,
  y: number,
  interpolation: number,
): void {
  const profile = HEALERS[entity.kind];
  if (!profile) return;
  let pulse = -Infinity;
  for (const event of state.events)
    if (
      event.type === "heal-pulse" &&
      event.tunnelId === undefined &&
      event.entityId === entity.id
    )
      pulse = Math.max(pulse, event.tick);
  // The event is stamped with the tick it happened in; step() has advanced
  // past it, so a pulse starts at age 0 on the first frame that shows it.
  const age = state.tick - 1 - pulse + interpolation;
  const fade = DEFINITIONS[entity.kind].weapon!.cooldown;
  if (age < 0 || age >= fade) return;
  const reduced = prefersReducedMotion();
  const t = age / fade,
    strength = (1 - t) * (1 - t);
  const radius = profile.radius * scale;
  ground.fillStyle(HEAL_GREEN, 0.26 * strength);
  ground.fillCircle(x, y, radius);
  ground.lineStyle(3, HEAL_GREEN, 0.95 * strength);
  ground.strokeCircle(x, y, radius);
  if (!reduced) {
    // A ripple runs from the healer to the edge as the pulse goes out.
    ground.lineStyle(2, PLUS_LIGHT, 0.7 * strength);
    ground.strokeCircle(x, y, radius * Math.min(1, 0.2 + t * 1.6));
  }
  for (let i = 0; i < PLUSES; i++) {
    const seed = entity.id * 97 + pulse * 13 + i,
      angle = noise(seed) * Math.PI * 2,
      distance = radius * (0.25 + 0.65 * noise(seed + 0.5)),
      px = x + Math.cos(angle) * distance,
      py = y + Math.sin(angle) * distance - (reduced ? 0 : t * 14),
      arm = 6 + 3 * noise(seed + 0.25);
    ground.fillStyle(0x0d3a20, 0.55 * strength);
    ground.fillRect(px - arm - 1, py - 3, arm * 2 + 2, 6);
    ground.fillRect(px - 3, py - arm - 1, 6, arm * 2 + 2);
    ground.fillStyle(PLUS_LIGHT, strength);
    ground.fillRect(px - arm, py - 2, arm * 2, 4);
    ground.fillRect(px - 2, py - arm, 4, arm * 2);
  }
}

/** A small white badge with a red cross beside a healer's head. */
export function drawHealerBadge(
  g: Phaser.GameObjects.Graphics,
  entity: Entity,
  x: number,
  headY: number,
): void {
  if (!HEALERS[entity.kind]) return;
  const bx = x + 11,
    by = headY + 4;
  g.fillStyle(0x0a1715, 0.85);
  g.fillCircle(bx, by, 6);
  g.fillStyle(0xf4f7f5, 1);
  g.fillCircle(bx, by, 5);
  g.fillStyle(0xd8343a, 1);
  g.fillRect(bx - 3.5, by - 1, 7, 2);
  g.fillRect(bx - 1, by - 3.5, 2, 7);
}
