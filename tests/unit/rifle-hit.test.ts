import { describe, expect, it, vi } from "vitest";
import type { BattleEvent, EntityKind } from "../../packages/shared/src";
import { DEFINITIONS, tileCenter } from "../../packages/content/src";
import {
  createGame,
  restore,
  serialize,
  spawnEntity,
  step,
} from "../../packages/simulation/src";
import {
  activeRifleHits,
  drawRifleHit,
  recoil,
} from "../../apps/web/src/rendering/rifle-hit";
import { exploreAll } from "../../packages/testing/src/explore";
import { broadside } from "../../packages/testing/src/broadside";

function duel(kind: EntityKind, shooters = 1, gun: EntityKind = "soldier") {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const firing = Array.from({ length: shooters }, () =>
    spawnEntity(state, gun, 0, tileCenter(12, 17)),
  );
  const target = spawnEntity(state, kind, 1, tileCenter(14, 17));
  // Square on its side (#633), so a Tank takes the rifle's ordinary damage.
  broadside(target, firing[0]!);
  target.weapon!.nextAttack = 10000;
  for (const unit of firing)
    unit.order = { type: "attack", targetId: target.id };
  return { state, firing, target };
}

describe("rifle impact feedback", () => {
  it.each([
    ["soldier", "infantry", 13],
    ["tank", "armor", 7],
    ["shielded-sentinel", "shield", 13],
  ] as const)(
    "shows a %s hit in the first frame that includes damage",
    (kind, material, damage) => {
      const { state, firing, target } = duel(kind);
      const x = target.x,
        y = target.y,
        hp = target.health,
        shield = target.shield;
      step(state);
      const hit = activeRifleHits(state.events, state.tick).get(target.id)!;
      expect(hit.material).toBe(material);
      expect(hit.event).toMatchObject({
        tick: 0,
        entityId: firing[0]!.id,
        to: { x, y },
        hit: { targetId: target.id, targetKind: kind, shooterKind: "soldier" },
      });
      expect(target).toMatchObject({ x, y });
      expect(hp + shield - target.health - target.shield).toBe(damage);
      expect(firing[0]!.weapon!.nextAttack).toBe(
        DEFINITIONS.soldier.weapon!.cooldown,
      );
      expect(recoil(hit, false) > 0).toBe(kind === "soldier");
      expect(recoil(hit, true)).toBe(0);
      expect(activeRifleHits(state.events, 8).size).toBe(0);
    },
  );

  it("records each shot's own shield response during a volley and renders one reaction per target", () => {
    const { state, target } = duel("shielded-sentinel", 3);
    target.shield = 2 * DEFINITIONS.soldier.weapon!.damage;
    step(state);
    const shots = state.events.filter((e) => e.type === "shot");
    expect(shots.map((e) => e.hit?.shield)).toEqual([
      "absorbed",
      "broken",
      "none",
    ]);
    expect(target.health).toBe(
      target.maxHealth - DEFINITIONS.soldier.weapon!.damage,
    );
    const first = activeRifleHits(shots, state.tick);
    expect(first.size).toBe(1);
    expect(first.get(target.id)).toMatchObject({
      material: "infantry",
      shieldBreakTick: 0,
    });
    expect(activeRifleHits(shots, state.tick)).toEqual(first);
  });

  it("retains the lethal impact point and target identity across a restore", () => {
    const { state, target } = duel("soldier");
    target.health = 1;
    step(state);
    const saved = restore(serialize(state));
    expect(saved.entities.some((e) => e.id === target.id)).toBe(false);
    expect(
      activeRifleHits(saved.events, saved.tick).get(target.id)?.event.to,
    ).toEqual({ x: target.x, y: target.y });
  });

  it("renders two armor sparks with fixed geometry under reduced motion and leaves shield breaks to the segmented rim", () => {
    const { state, target } = duel("tank");
    step(state);
    type HitGraphics = Parameters<typeof drawRifleHit>[0];
    const lineStyle = vi.fn<HitGraphics["lineStyle"]>();
    const lineBetween = vi.fn<HitGraphics["lineBetween"]>();
    function geometry(tick: number, reduced: boolean) {
      lineBetween.mockClear();
      const hit = activeRifleHits(state.events, tick).get(target.id)!;
      drawRifleHit({ lineStyle, lineBetween }, 20, 30, hit, reduced);
      return [...lineBetween.mock.calls];
    }
    const staticSparks = geometry(1, true);
    expect(staticSparks).toHaveLength(2);
    expect(geometry(3, true)).toEqual(staticSparks);
    expect(geometry(1, false)).not.toEqual(geometry(3, false));
    const breaking = duel("shielded-sentinel");
    breaking.target.shield = 5;
    step(breaking.state);
    const hit = activeRifleHits(breaking.state.events, breaking.state.tick).get(
      breaking.target.id,
    )!;
    expect(hit).toMatchObject({ material: "broken", shieldBreakTick: 0 });
    lineBetween.mockClear();
    drawRifleHit({ lineStyle, lineBetween }, 20, 30, hit, false);
    expect(lineBetween).not.toHaveBeenCalled();
  });

  it("leaves legacy, heavy and artillery shot presentation on their own paths", () => {
    for (const gun of ["tank", "artillery", "sniper-tower"] as const) {
      const { state } = duel("soldier", 1, gun);
      step(state);
      expect(state.events.some((e) => e.type === "shot")).toBe(true);
      expect(activeRifleHits(state.events, state.tick).size).toBe(0);
    }
    const { state } = duel("soldier");
    step(state);
    const legacy = restore(serialize(state));
    for (const event of legacy.events) delete event.hit;
    expect(activeRifleHits(legacy.events, legacy.tick).size).toBe(0);
    const future = state.events.map((e): BattleEvent => ({ ...e, tick: 100 }));
    expect(activeRifleHits(future, state.tick).size).toBe(0);
  });
});
