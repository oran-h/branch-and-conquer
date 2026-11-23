import type Phaser from "phaser";
import type { Entity, FallingWreck, GameState } from "@bac/shared";
import { altitudeOf, PRESENTATION } from "../art/presentation";
import { directionFrame, entitySheet, sheetTexture } from "../art/units3d";
import {
  HELICOPTER_ROTOR,
  tailRotorPlacement,
} from "../art/units3d/helicopter-rotor";
import { WORLD_TO_SCREEN as scale } from "./metrics";

/** Main rotor turn per tick, in radians: about three turns a second. */
const MAIN_ROTOR_SPEED = 0.95;
/** Tail rotors turn faster than the main rotor. */
const TAIL_ROTOR_SPEED = 1.6;
/** Rotor wash rings expand and fade over this many ticks. */
const WASH_TICKS = 24;

/** The main rotor's hub on the screen and its blade length, for a sprite. */
export function rotorHub(
  x: number,
  y: number,
  displaySize: number,
): { x: number; y: number; radius: number } {
  return {
    x,
    y: y - HELICOPTER_ROTOR.hubLift * displaySize,
    radius: HELICOPTER_ROTOR.radius * displaySize,
  };
}

/**
 * The spinning main rotor, in the camera's perspective: the blades turn in a
 * horizontal plane, so their tips trace an ellipse `squash` times as tall as
 * it is wide. With reduced motion the blades stand still over a faint disc,
 * so the helicopter still reads as one. `blades` lets a falling wreck lose
 * some.
 */
export function drawRotors(
  g: Phaser.GameObjects.Graphics,
  hub: { x: number; y: number; radius: number },
  spin: number,
  reduced: boolean,
  blades = 4,
): void {
  const { x, y, radius } = hub;
  const squash = HELICOPTER_ROTOR.squash;
  const tip = (a: number) => ({
    x: x + Math.cos(a) * radius,
    y: y + Math.sin(a) * radius * squash,
  });
  // The blur disc of the blades in motion.
  g.fillStyle(0xd8e2d4, reduced ? 0.1 : 0.16);
  g.fillEllipse(x, y, radius * 2, radius * 2 * squash);
  g.lineStyle(1, 0xd8e2d4, 0.28);
  g.strokeEllipse(x, y, radius * 2, radius * 2 * squash);
  const angle = reduced ? Math.PI / 4 : spin;
  const width = Math.max(1.5, radius * 0.09);
  for (let i = 0; i < blades; i++) {
    const a = angle + (i * Math.PI * 2) / 4;
    if (!reduced)
      // Two fading copies behind each blade read as motion blur.
      for (const [lag, alpha] of [
        [0.32, 0.12],
        [0.16, 0.24],
      ] as const) {
        const end = tip(a - lag);
        g.lineStyle(width, 0x15191b, alpha);
        g.lineBetween(x, y, end.x, end.y);
      }
    const end = tip(a);
    g.lineStyle(width, 0x15191b, 0.9);
    g.lineBetween(x, y, end.x, end.y);
  }
  g.fillStyle(0x7f8a8c, 1);
  g.fillEllipse(x, y, width * 2.2, width * 2.2 * squash);
}

/**
 * The spinning tail rotor at the tail hub of the frame actually shown
 * (`facing` rounded to the sheet's 16 headings). Its blades turn in a
 * vertical plane along the boom, so it reads as a small disc from the side and
 * a short upright blur from nose or tail. Like the main rotor, it stands
 * still with reduced motion.
 */
export function drawTailRotor(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  displaySize: number,
  facing: number,
  spin: number,
  reduced: boolean,
): void {
  const { hub, along, up } = tailRotorPlacement(directionFrame(facing));
  const cx = x + hub.x * displaySize,
    cy = y + hub.y * displaySize;
  const reach = (a: number) => ({
    x: (along.x * Math.cos(a) + up.x * Math.sin(a)) * displaySize,
    y: (along.y * Math.cos(a) + up.y * Math.sin(a)) * displaySize,
  });
  g.fillStyle(0xd8e2d4, reduced ? 0.12 : 0.22);
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = reach((i / 16) * Math.PI * 2);
    if (i === 0) g.moveTo(cx + r.x, cy + r.y);
    else g.lineTo(cx + r.x, cy + r.y);
  }
  g.closePath();
  g.fillPath();
  const width = Math.max(1, displaySize * 0.014);
  const angle = reduced ? Math.PI / 4 : spin;
  for (const [lag, alpha] of reduced
    ? ([[0, 0.9]] as const)
    : ([
        [0.5, 0.2],
        [0, 0.9],
      ] as const))
    for (let blade = 0; blade < 2; blade++) {
      const r = reach(angle - lag + (blade * Math.PI) / 2);
      g.lineStyle(width, 0x15191b, alpha);
      g.lineBetween(cx - r.x, cy - r.y, cx + r.x, cy + r.y);
    }
}

/**
 * Dust blown outwards under a flying helicopter: rings that expand from its
 * shadow and fade. Drawn on the ground layer; nothing with reduced motion.
 */
export function drawRotorWash(
  ground: Phaser.GameObjects.Graphics,
  id: number,
  x: number,
  y: number,
  radius: number,
  time: number,
): void {
  for (let ring = 0; ring < 3; ring++) {
    const phase =
      ((time + id * 7 + (ring * WASH_TICKS) / 3) % WASH_TICKS) / WASH_TICKS;
    const r = radius * (0.9 + phase * 1.4);
    ground.lineStyle(2, 0xc8b98f, 0.22 * (1 - phase));
    ground.strokeEllipse(x, y, r * 2, r * 0.85);
  }
  // A few dust motes thrown out along the rings.
  for (let mote = 0; mote < 6; mote++) {
    const phase = ((time * 0.8 + mote * 4 + id * 3) % WASH_TICKS) / WASH_TICKS;
    const a = mote * 1.05 + id;
    const r = radius * (1 + phase * 1.2);
    ground.fillStyle(0xd3c49a, 0.3 * (1 - phase));
    ground.fillCircle(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.42, 1.6);
  }
}

/** Rotor angle at a fractional tick, so the blades move smoothly between ticks. */
export function rotorSpin(id: number, time: number): number {
  return time * MAIN_ROTOR_SPEED + id * 0.7;
}

/**
 * One layer per flying helicopter, just above its body's depth, for the
 * rotors. The body texture cannot hold them because it is baked once; drawing
 * them on the shared overlay would put them under the lifted body.
 */
export class HelicopterRotors {
  private readonly layers = new Map<number, Phaser.GameObjects.Graphics>();
  constructor(private readonly scene: Phaser.Scene) {}

  draw(
    entity: Entity,
    sprite: Phaser.GameObjects.Image,
    time: number,
    reduced: boolean,
  ): void {
    let layer = this.layers.get(entity.id);
    if (!layer) {
      layer = this.scene.add.graphics();
      this.layers.set(entity.id, layer);
    }
    layer
      .clear()
      // Above the body and its damage layers (+0.01, +0.02), so the blades
      // turn over the fire and smoke.
      .setDepth(sprite.depth + 0.03)
      .setAlpha(sprite.alpha);
    // The tail rotor first: the main blades sweep over the tail.
    drawTailRotor(
      layer,
      sprite.x,
      sprite.y,
      sprite.displayHeight,
      entity.facing,
      rotorSpin(entity.id, time) * TAIL_ROTOR_SPEED,
      reduced,
    );
    drawRotors(
      layer,
      rotorHub(sprite.x, sprite.y, sprite.displayHeight),
      rotorSpin(entity.id, time),
      reduced,
    );
  }

  /** Drops the layers of helicopters that are gone. */
  prune(current: ReadonlySet<number>): void {
    for (const [id, layer] of this.layers)
      if (!current.has(id)) {
        layer.destroy();
        this.layers.delete(id);
      }
  }

  reset(): void {
    for (const layer of this.layers.values()) layer.destroy();
    this.layers.clear();
  }
}

/** How far the wreck has fallen, 0 when shot down and 1 on landing. */
export function fallProgress(wreck: FallingWreck, time: number): number {
  const total = Math.max(1, wreck.landTick - wreck.startTick);
  return Math.min(1, Math.max(0, (time - wreck.startTick) / total));
}

function wreckKey(w: FallingWreck): string {
  return String(w.id);
}

/**
 * Falling wrecks (#328): the helicopter's body, spinning faster as it drops
 * from its flying height to the ground, trailing fire and smoke, with a
 * shadow that grows as it nears the ground. Drawn from `state.wrecks`, so it
 * follows the simulation's fall exactly and stops when the wreck lands.
 */
export class FallingWrecks {
  private readonly bodies = new Map<
    string,
    { sprite: Phaser.GameObjects.Image; layer: Phaser.GameObjects.Graphics }
  >();
  constructor(private readonly scene: Phaser.Scene) {}

  render(
    state: Pick<GameState, "wrecks">,
    time: number,
    ground: Phaser.GameObjects.Graphics,
    airDepth: number,
    reduced: boolean,
  ): void {
    const current = new Set(state.wrecks.map(wreckKey));
    for (const [key, body] of this.bodies)
      if (!current.has(key)) {
        body.sprite.destroy();
        body.layer.destroy();
        this.bodies.delete(key);
      }
    for (const wreck of state.wrecks) {
      const key = wreckKey(wreck);
      let body = this.bodies.get(key);
      if (!body) {
        body = {
          sprite: this.scene.add.image(
            0,
            0,
            sheetTexture(wreck.kind, wreck.owner),
          ),
          layer: this.scene.add.graphics(),
        };
        const sheet = entitySheet(wreck.kind);
        if (sheet) body.sprite.setOrigin(sheet.origin.x, sheet.origin.y);
        this.bodies.set(key, body);
      }
      const p = fallProgress(wreck, time);
      const lift = altitudeOf(wreck.kind);
      const size =
        entitySheet(wreck.kind)?.displaySize ??
        PRESENTATION[wreck.kind].displaySize;
      const x = wreck.x * scale,
        groundY = wreck.y * scale;
      // It drops slowly at first and faster near the ground.
      const height = lift * (1 - p * p);
      const y = groundY - height;
      // The tail rotor is gone (none is drawn on a wreck): the body spins,
      // faster and faster, shown by turning through the baked headings.
      const spin = reduced ? 0 : p * p * Math.PI * 5;
      const radius = PRESENTATION[wreck.kind].selectionRadius;
      ground.fillStyle(0x06100e, 0.35 + 0.3 * p);
      ground.fillEllipse(
        x,
        groundY + radius * 0.35,
        radius * (1.4 + 0.8 * p),
        radius * (0.6 + 0.35 * p),
      );
      body.sprite
        .setPosition(x, y)
        .setDisplaySize(size, size)
        .setFrame(directionFrame(wreck.facing + spin))
        .setTint(0xb0a090)
        .setDepth(airDepth + groundY);
      const layer = body.layer.clear().setDepth(airDepth + groundY + 0.01);
      // Smoke left behind along the fall, older puffs higher and wider.
      if (!reduced)
        for (let puff = 6; puff >= 1; puff--) {
          const back = Math.max(0, p - puff * 0.07);
          const py = groundY - lift * (1 - back * back);
          const grow = 1 + puff * 0.5;
          layer.fillStyle(0x6b6660, 0.62 - puff * 0.07);
          layer.fillCircle(x + puff * 3, py - puff * 3, 5 * grow);
        }
      // Fire from the engines.
      layer.fillStyle(0xff7a2e, 0.85);
      const fireY = y - size * 0.1;
      layer.fillCircle(
        x,
        fireY,
        7 + (reduced ? 0 : Math.sin(time * 1.7) * 1.5),
      );
      layer.fillStyle(0xffd27a, 0.9);
      layer.fillCircle(x, fireY, 3.5);
      // The main rotor winds down and has lost two blades.
      drawRotors(
        layer,
        rotorHub(x, y, size),
        (wreck.startTick + 40 * (1 - (1 - p) * (1 - p))) * MAIN_ROTOR_SPEED,
        reduced,
        2,
      );
    }
  }

  reset(): void {
    for (const body of this.bodies.values()) {
      body.sprite.destroy();
      body.layer.destroy();
    }
    this.bodies.clear();
  }
}
