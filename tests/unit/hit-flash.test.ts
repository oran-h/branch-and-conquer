import { describe, expect, it, vi } from "vitest";
import type Phaser from "phaser";
import type { BattleEvent, EntityKind } from "../../packages/shared/src/index";
import {
  activeHitFlashes,
  HIT_FLASH_TICKS,
  hitFlashTint,
} from "../../apps/web/src/rendering/hit-flash";
import { ROCKET_FLIGHT } from "../../apps/web/src/rendering/rocket-shot";
import {
  drawRocketShot as drawSalvoShot,
  ROCKET_FLIGHT_TICKS,
} from "../../apps/web/src/rendering/rockets";
import { drawRocketShot } from "../../apps/web/src/rendering/rocket-shot";
import { drawArtilleryShot } from "../../apps/web/src/rendering/artillery-shot";
import { drawGrenadeShot } from "../../apps/web/src/rendering/grenade-shot";
import { TEAM_SHOT } from "../../apps/web/src/rendering/team-shot";

// Readable shots (#493): the hit flash and team-coloured shots.

/** A direct hit on `targetId`, fired on `tick` by a `shooterKind`. */
function shot(
  tick: number,
  targetId: number,
  shooterKind: EntityKind = "soldier",
): BattleEvent {
  return {
    tick,
    type: "shot",
    entityId: 1,
    owner: 0,
    from: { x: 0, y: 0 },
    to: { x: 1000, y: 0 },
    hit: { shooterKind, targetId, targetKind: "soldier", shield: "none" },
  };
}

describe("hit flash", () => {
  it("lights a directly hit target at once, fading out over its ticks", () => {
    const events = [shot(10, 7)];
    expect(activeHitFlashes(events, 10).get(7)).toBe(1);
    expect(activeHitFlashes(events, 11).get(7)).toBeLessThan(1);
    expect(activeHitFlashes(events, 10 + HIT_FLASH_TICKS).has(7)).toBe(false);
  });

  it("waits for a drawn rocket or salvo to arrive before flashing", () => {
    const rocket = [shot(10, 7, "rpg-soldier")];
    expect(activeHitFlashes(rocket, 10).has(7)).toBe(false);
    expect(activeHitFlashes(rocket, 10 + ROCKET_FLIGHT).get(7)).toBe(1);
    const salvo = [shot(10, 7, "aircraft")];
    expect(activeHitFlashes(salvo, 10 + ROCKET_FLIGHT_TICKS - 1).has(7)).toBe(
      false,
    );
    expect(activeHitFlashes(salvo, 10 + ROCKET_FLIGHT_TICKS).get(7)).toBe(1);
  });

  it("takes the newest hit when a target is hit several times", () => {
    expect(activeHitFlashes([shot(10, 7), shot(12, 7)], 12).get(7)).toBe(1);
  });

  it("never flashes for a shot without a recorded target (a hidden shooter)", () => {
    const hidden = shot(10, 7);
    delete hidden.hit;
    expect(activeHitFlashes([hidden], 10).size).toBe(0);
  });

  it("is white at full strength and only a soft glow with reduced motion", () => {
    expect(hitFlashTint(1, false)).toBe(0xffffff);
    expect(hitFlashTint(0, false)).toBe(0);
    expect(hitFlashTint(1, true)).toBeLessThan(0x808080);
  });
});

function drawing() {
  const g = {
    lineStyle: vi.fn(),
    lineBetween: vi.fn(),
    strokeCircle: vi.fn(),
    fillStyle: vi.fn(),
    fillCircle: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    strokePath: vi.fn(),
    fillTriangle: vi.fn(),
  };
  const colors = () =>
    [...g.lineStyle.mock.calls, ...g.fillStyle.mock.calls].map(
      (call) => call[call.length === 3 ? 1 : 0] as number,
    );
  return { colors, graphics: g as unknown as Phaser.GameObjects.Graphics };
}

describe("every weapon's shot carries its side's colour", () => {
  const from = { x: 0, y: 0 },
    to = { x: 100, y: 0 };
  const weapons: [
    string,
    (g: Phaser.GameObjects.Graphics, owner: 0 | 1) => void,
  ][] = [
    ["artillery", (g, o) => drawArtilleryShot(g, from, to, 2, false, o)],
    ["RPG rocket", (g, o) => drawRocketShot(g, from, to, 1, false, o)],
    ["helicopter salvo", (g, o) => drawSalvoShot(g, from, to, 2, false, o)],
    ["grenade", (g, o) => drawGrenadeShot(g, from, to, 1, 40, o, false)],
  ];

  for (const [name, draw] of weapons)
    it(`draws the ${name} in blue for the player and red for the enemy`, () => {
      for (const owner of [0, 1] as const) {
        const { colors, graphics } = drawing();
        draw(graphics, owner);
        expect(colors(), `${name}, player ${owner}`).toContain(
          TEAM_SHOT[owner],
        );
        expect(colors()).not.toContain(TEAM_SHOT[owner === 0 ? 1 : 0]);
      }
    });
});
