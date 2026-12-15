import type Phaser from "phaser";
import type { GameState, PlayerId } from "@bac/shared";
import { HEALING_CRATE, SUPPLY_DROP } from "@bac/content";
import { supplyDropKind } from "@bac/simulation";
import { supplyDropDisplay } from "../game/supply-drop-display";
import { TILE_PIXELS, WORLD_TO_SCREEN } from "./metrics";

const CRATE_GOLD = 0xffcf5a;
const CRATE_DARK = 0x3a2a12;
const CONTESTED = 0xffffff;
/** The healing ring of a healing crate, in the heal effect's green. */
const HEAL_GREEN = 0x8dffb0;
const TEAM = { 0: 0x73c8f5, 1: 0xf57d68 } as const;
/** Dashes (and as many gaps) around a contested ring. */
const DASHES = 24;
/**
 * Stroke outlines of the holder's letter, B for Blue and R for Red, in a
 * 7 × 10 box from its top-left corner.
 */
const LETTERS: Record<PlayerId, readonly (readonly number[])[]> = {
  0: [
    [0, 0, 0, 10],
    [0, 0, 4, 0, 6, 1.5, 6, 3.5, 4, 5, 0, 5],
    [4, 5, 6.5, 6.5, 6.5, 8.5, 4, 10, 0, 10],
  ],
  1: [
    [0, 0, 0, 10],
    [0, 0, 4, 0, 6, 1.5, 6, 3.5, 4, 5, 0, 5],
    [3, 5, 6.5, 10],
  ],
};
let reducedMotion: MediaQueryList | undefined;

/** A small dark badge with the holder's letter, so the side reads without colour. */
function drawHolderBadge(
  g: Phaser.GameObjects.Graphics,
  holder: PlayerId,
  x: number,
  y: number,
): void {
  g.fillStyle(0x101814, 0.9);
  g.fillRect(x - 9, y - 10, 18, 20);
  g.lineStyle(1.5, TEAM[holder], 1);
  g.strokeRect(x - 9, y - 10, 18, 20);
  g.lineStyle(2, TEAM[holder], 1);
  for (const stroke of LETTERS[holder]) {
    g.beginPath();
    g.moveTo(x - 3.5 + stroke[0]!, y - 5 + stroke[1]!);
    for (let i = 2; i < stroke.length; i += 2)
      g.lineTo(x - 3.5 + stroke[i]!, y - 5 + stroke[i + 1]!);
    g.strokePath();
  }
}

/** A white cross with a dark outline: the medical symbol of a healing crate. */
function drawCross(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  size: number,
): void {
  const arm = size / 3;
  g.fillStyle(CRATE_DARK, 1);
  g.fillRect(x - size / 2 - 1, y - arm / 2 - 1, size + 2, arm + 2);
  g.fillRect(x - arm / 2 - 1, y - size / 2 - 1, arm + 2, size + 2);
  g.fillStyle(0xffffff, 1);
  g.fillRect(x - size / 2, y - arm / 2, size, arm);
  g.fillRect(x - arm / 2, y - size / 2, arm, size);
}

/**
 * The announced landing marker, or the landed crate with a capture ring
 * that differs by shape for each state: solid gold when open, dashed white
 * when contested, and the holder's progress arc with a B or R badge when
 * held. Presentation only: the pulse follows the simulation tick and stops
 * when reduced motion is requested. A healing crate (#421) also shows its
 * healing ring and a white cross, from the announcement on.
 */
export function drawSupplyDrop(
  g: Phaser.GameObjects.Graphics,
  state: Readonly<GameState>,
): void {
  const drop = state.supplyDrop;
  if (!drop) return;
  reducedMotion ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  const x = (drop.tileX + 0.5) * TILE_PIXELS,
    y = (drop.tileY + 0.5) * TILE_PIXELS;
  const radius = SUPPLY_DROP.radius * WORLD_TO_SCREEN;
  const pulse = reducedMotion.matches
    ? 0
    : (Math.sin((state.tick / 20) * Math.PI) + 1) / 2;
  const healing = supplyDropKind(drop) === "healing";
  if (healing) {
    // The faint outer ring: units inside it are healed on capture.
    g.lineStyle(2, HEAL_GREEN, 0.55);
    g.strokeCircle(x, y, HEALING_CRATE.radius * WORLD_TO_SCREEN);
  }
  if (state.tick < drop.landTick) {
    // Landing target: capture ring, a filled disc and crosshair at the centre.
    g.lineStyle(2, CRATE_GOLD, 0.55 + 0.3 * pulse);
    g.strokeCircle(x, y, radius);
    g.fillStyle(CRATE_DARK, 0.75);
    g.fillCircle(x, y, 17);
    g.lineStyle(3, CRATE_GOLD, 1);
    g.strokeCircle(x, y, 17 + 3 * pulse);
    g.lineBetween(x - 26, y, x - 9, y);
    g.lineBetween(x + 9, y, x + 26, y);
    g.lineBetween(x, y - 26, x, y - 9);
    g.lineBetween(x, y + 9, x, y + 26);
    if (healing) drawCross(g, x, y, 14);
    else {
      g.fillStyle(CRATE_GOLD, 1);
      g.fillCircle(x, y, 4);
    }
    return;
  }
  const display = supplyDropDisplay(state);
  if (display.kind === "contested") {
    // Dashed white ring: both sides are in it, nobody gains.
    g.fillStyle(CONTESTED, 0.08);
    g.fillCircle(x, y, radius);
    g.lineStyle(3, CONTESTED, 0.95);
    const step = (2 * Math.PI) / DASHES;
    for (let i = 0; i < DASHES; i++) {
      g.beginPath();
      g.arc(x, y, radius, i * step, (i + 0.5) * step);
      g.strokePath();
    }
  } else if (display.kind === "held") {
    // A faint track in the holder's colour and its arc clockwise from the top.
    const team = TEAM[display.holder];
    const start = -Math.PI / 2;
    g.fillStyle(team, 0.1);
    g.fillCircle(x, y, radius);
    g.lineStyle(2, team, 0.4);
    g.strokeCircle(x, y, radius);
    g.lineStyle(5, team, 1);
    g.beginPath();
    g.arc(
      x,
      y,
      radius,
      start,
      start +
        (2 * Math.PI * Math.max(1, display.progress)) /
          SUPPLY_DROP.captureTicks,
    );
    g.strokePath();
  } else {
    // Solid gold ring: the crate is open.
    g.fillStyle(CRATE_GOLD, 0.1);
    g.fillCircle(x, y, radius);
    g.lineStyle(2, CRATE_GOLD, 0.8);
    g.strokeCircle(x, y, radius);
  }
  // The crate: a gold box with dark straps.
  const half = 13 + pulse;
  g.fillStyle(0x000000, 0.35);
  g.fillRect(x - half + 3, y - half + 4, 2 * half, 2 * half);
  g.fillStyle(CRATE_GOLD, 1);
  g.fillRect(x - half, y - half, 2 * half, 2 * half);
  g.lineStyle(3, CRATE_DARK, 1);
  g.strokeRect(x - half, y - half, 2 * half, 2 * half);
  if (healing) drawCross(g, x, y, 2 * half - 6);
  else {
    g.lineBetween(x - half, y, x + half, y);
    g.lineBetween(x, y - half, x, y + half);
  }
  if (display.kind === "held")
    drawHolderBadge(g, display.holder, x + 26, y - 26);
}
