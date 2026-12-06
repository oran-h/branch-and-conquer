import type Phaser from "phaser";
import type { Entity } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { IRON_DOME_DISH, IRON_DOME_TEXTURE_SIZE } from "../art/units/iron-dome";
import { IRON_DOME_DISPLAY_SIZE, spriteOffset } from "../art/presentation";
import { muzzle } from "./buildings";

type Graphics = Phaser.GameObjects.Graphics;

/** Where the radar dish sits, in screen pixels from the building's position. */
const DISH = spriteOffset(
  IRON_DOME_DISH,
  IRON_DOME_TEXTURE_SIZE,
  IRON_DOME_DISPLAY_SIZE,
);
/** Ticks the launch flash stays lit after the dome fires. */
const FLASH_TICKS = 4;

const reducedMotion =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : undefined;

/**
 * Animated parts of an Iron Dome that the still texture cannot show: the
 * radar dish turns, a lamp on the mast shows whether the battery is ready
 * (green) or reloading (amber), and the launcher flashes when it fires.
 * Purely cosmetic: it reads the building's `nextAttack` and never changes it.
 */
export function drawIronDomeEffects(
  g: Graphics,
  building: Entity,
  x: number,
  y: number,
  tick: number,
): void {
  if (building.kind !== "iron-dome" || building.construction > 0) return;
  const def = DEFINITIONS[building.kind];
  const reduced = reducedMotion?.matches ?? false;
  const remaining = building.weapon!.nextAttack - tick;
  const ready = remaining <= 0;

  // Radar dish: a flat disc whose width follows a sweep, so it seems to turn.
  const sweep = reduced ? 0 : Math.abs(Math.cos(tick * 0.12 + building.id));
  const dishX = x + DISH.x,
    dishY = y + DISH.y;
  g.fillStyle(0xc2d0c6, 1);
  g.fillEllipse(dishX, dishY, 4 + 11 * sweep, 9);
  g.lineStyle(1.5, 0x17282a, 1);
  g.strokeEllipse(dishX, dishY, 4 + 11 * sweep, 9);
  g.fillStyle(0x17282a, 1);
  g.fillCircle(dishX + (sweep > 0.5 ? 2 : -2), dishY - 1, 1.2);

  // Status lamp above the dish: steady green when ready, amber when reloading.
  const pulse = reduced || !ready ? 1 : 0.65 + 0.35 * Math.sin(tick * 0.2);
  g.fillStyle(ready ? 0x7cf58a : 0xffb347, pulse);
  g.fillCircle(dishX, dishY - 8, 1.8);

  // Launch flash at the tubes' mouths.
  const age = def.weapon!.cooldown - remaining;
  if (age >= 0 && age < FLASH_TICKS) {
    const mouth = muzzle(building.kind, x, y, building.facing)!;
    const fade = (FLASH_TICKS - age) / FLASH_TICKS;
    g.fillStyle(0xffe5aa, 0.9 * fade);
    g.fillCircle(mouth.x, mouth.y, reduced ? 6 : 4 + 5 * fade);
    if (!reduced) {
      // A short plume of smoke rising behind the launcher.
      g.fillStyle(0xdfe7e0, 0.45 * fade);
      g.fillCircle(mouth.x - 3, mouth.y + 4 + age, 3 + age * 0.6);
    }
  }
}
