import { describe, expect, it } from "vitest";
import {
  FOOTPRINT,
  IRON_CURTAIN_RADIUS,
  IRON_CURTAIN_TICKS,
  tileCenter,
} from "@bac/content";
import { TILE } from "@bac/shared";
import {
  hashState,
  headquarters,
  ironCurtainCovers,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { applyDamage } from "../../simulation/src/entities";
import {
  OWNERS,
  curtain,
  emptyCurtainGame,
  hurt,
  other,
  place,
  run,
} from "./iron-curtain-helpers";

// Who an Iron Curtain protects, for how long, and what ends it (#810).

const at = { x: 30, y: 20 };
const centre = tileCenter(at.x, at.y);

describe("who an Iron Curtain covers (#810)", () => {
  it.each(OWNERS)(
    "covers the caster's own units inside the circle, up to its edge, and nobody else (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      const inside = place(state, "soldier", owner, centre);
      const edge = place(state, "tank", owner, {
        x: centre.x + IRON_CURTAIN_RADIUS,
        y: centre.y,
      });
      const outside = place(state, "soldier", owner, {
        x: centre.x,
        y: centre.y + IRON_CURTAIN_RADIUS + 1,
      });
      const enemy = place(state, "soldier", other(owner), {
        x: centre.x - 1000,
        y: centre.y,
      });
      expect(curtain(state, owner, at.x, at.y)).toEqual({ ok: true });
      step(state);
      expect(inside.ironCurtain).toBe(true);
      expect(edge.ironCurtain).toBe(true);
      expect(outside.ironCurtain).toBeUndefined();
      expect(enemy.ironCurtain).toBeUndefined();
      // Underground travellers are not on the field to be covered.
      const cast = state.ironCurtains[0]!;
      expect(ironCurtainCovers(cast, inside)).toBe(true);
      expect(
        ironCurtainCovers(cast, {
          ...inside,
          tunnel: {} as NonNullable<typeof inside.tunnel>,
        }),
      ).toBe(false);
    },
  );

  it.each(OWNERS)("covers the caster's headquarters (owner %i)", (owner) => {
    const state = emptyCurtainGame();
    const hq = headquarters(state, owner)!;
    expect(
      curtain(state, owner, Math.floor(hq.x / 1000), Math.floor(hq.y / 1000)),
    ).toEqual({ ok: true });
    step(state);
    expect(hq.ironCurtain).toBe(true);
    expect(headquarters(state, other(owner))!.ironCurtain).toBeUndefined();
    const health = hq.health;
    applyDamage(hq, 500);
    expect(hq.health).toBe(health);
  });

  it.each(OWNERS)(
    "covers a building only once the circle reaches its centre, not when it covers part of it (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      const hq = headquarters(state, owner)!;
      // Casts along the row, away from the map edge, ordered by distance.
      const away = owner === 0 ? 1 : -1;
      const hx = Math.floor(hq.x / TILE),
        hy = Math.floor(hq.y / TILE);
      const casts = [1, 2, 3, 4, 5, 6].map((d) => {
        const tileX = hx + away * d;
        const c = tileCenter(tileX, hy);
        return {
          owner,
          tileX,
          tileY: hy,
          reach: Math.hypot(c.x - hq.x, c.y - hq.y),
        };
      });
      // The footprint reaches 1.5 tiles out from the centre (a 3×3 building).
      const edge = (FOOTPRINT.headquarters + 0.5) * TILE;
      const partly = casts.find(
        (c) =>
          c.reach > IRON_CURTAIN_RADIUS && c.reach - edge < IRON_CURTAIN_RADIUS,
      )!;
      const centred = casts.find((c) => c.reach <= IRON_CURTAIN_RADIUS)!;
      expect(partly).toBeDefined();
      expect(centred).toBeDefined();
      expect(ironCurtainCovers(partly, hq)).toBe(false);
      expect(ironCurtainCovers(centred, hq)).toBe(true);
    },
  );
});

describe("what an Iron Curtain does (#810)", () => {
  it.each(OWNERS)(
    "blocks all damage for exactly its time, then lets it through again (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      const unit = place(state, "tank", owner, centre);
      curtain(state, owner, at.x, at.y);
      step(state);
      const start = state.ironCurtains[0]!.startTick;
      const hit = { owner, hit: () => expect.unreachable("no hit") };
      // Its last protected tick is start + duration - 1.
      while (state.tick < start + IRON_CURTAIN_TICKS) {
        applyDamage(unit, unit.health + unit.shield, hit);
        expect(unit.health).toBe(unit.maxHealth);
        step(state);
      }
      expect(unit.ironCurtain).toBeUndefined();
      applyDamage(unit, 10);
      expect(unit.health).toBe(unit.maxHealth - 10);
    },
  );

  it.each(OWNERS)(
    "keeps a protected unit fighting: it wins a duel it would otherwise trade (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      const unit = place(state, "soldier", owner, centre);
      const enemy = place(state, "soldier", other(owner), {
        x: centre.x + 2500 + IRON_CURTAIN_RADIUS,
        y: centre.y,
      });
      // Out of the circle, the enemy is in range only of the unit's own shots.
      unit.x = enemy.x - 2500;
      curtain(state, owner, Math.floor(unit.x / 1000), at.y);
      run(state, 60);
      expect(unit.ironCurtain).toBe(true);
      expect(hurt(unit)).toBe(false);
      expect(hurt(enemy)).toBe(true);
      expect(enemy.ironCurtain).toBeUndefined();
    },
  );

  it.each(OWNERS)(
    "follows a unit that leaves the circle, but not one that arrives later (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      const runner = place(state, "soldier", owner, centre);
      curtain(state, owner, at.x, at.y);
      step(state);
      runner.x += 8000;
      const late = place(state, "soldier", owner, centre);
      step(state);
      applyDamage(runner, 10);
      applyDamage(late, 10);
      expect(hurt(runner)).toBe(false);
      expect(hurt(late)).toBe(true);
    },
  );

  it.each(OWNERS)(
    "ends for a Sentinel that boards a transport, while the transport keeps it (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      // Beside the headquarters, as in the Troop Transport's own tests,
      // mirrored for the second side.
      const hq = headquarters(state, owner)!;
      const side = owner === 0 ? 1 : -1;
      const x = Math.floor(hq.x / 1000) + 5 * side;
      const y = Math.floor(hq.y / 1000);
      const transport = place(
        state,
        "troop-transport",
        owner,
        tileCenter(x, y),
      );
      const sentinel = place(
        state,
        "soldier",
        owner,
        tileCenter(x, y + 2 * side),
      );
      curtain(state, owner, x, y);
      step(state);
      expect(sentinel.ironCurtain).toBe(true);
      expect(
        submitCommand(state, {
          type: "board",
          playerId: owner,
          tick: state.tick,
          entityIds: [sentinel.id],
          transportId: transport.id,
        }).ok,
      ).toBe(true);
      for (let i = 0; i < 400 && !transport.passengers?.length; i++)
        step(state);
      expect(transport.passengers).toEqual([sentinel]);
      expect(sentinel.ironCurtain).toBeUndefined();
      expect(transport.ironCurtain).toBe(true);
    },
  );
});

describe("saving an Iron Curtain (#810)", () => {
  it("restores the protection mid-curtain and plays on identically", () => {
    const state = emptyCurtainGame();
    const units = OWNERS.map((owner) =>
      place(state, "tank", owner, tileCenter(at.x + owner * 6, at.y)),
    );
    for (const owner of OWNERS) curtain(state, owner, at.x + owner * 6, at.y);
    run(state, 50);
    const copy = restore(serialize(state));
    expect(
      units.map((u) => copy.entities.find((e) => e.id === u.id)!.ironCurtain),
    ).toEqual([true, true]);
    for (const s of [state, copy]) run(s, IRON_CURTAIN_TICKS);
    expect(hashState(copy)).toBe(hashState(state));
    expect(copy.entities.some((e) => e.ironCurtain)).toBe(false);
  });

  it("rejects protection without a curtain in force, of another kind, or aboard a transport", () => {
    const fresh = () => {
      const state = emptyCurtainGame();
      const unit = place(state, "soldier", 0, centre);
      const transport = place(state, "troop-transport", 0, {
        x: centre.x + 1500,
        y: centre.y,
      });
      curtain(state, 0, at.x, at.y);
      step(state);
      return { state, unit, transport };
    };
    const ok = fresh();
    expect(() => restore(serialize(ok.state))).not.toThrow();

    // A flag left on after its curtain ended.
    const ended = fresh();
    run(ended.state, IRON_CURTAIN_TICKS);
    ended.unit.ironCurtain = true;
    const other1 = fresh();
    other1.unit.owner = 1;
    const notTrue = fresh();
    (notTrue.unit as { ironCurtain: unknown }).ironCurtain = 1;
    const aboard = fresh();
    aboard.state.entities = aboard.state.entities.filter(
      (e) => e !== aboard.unit,
    );
    aboard.transport.passengers = [aboard.unit];
    for (const bad of [ended, other1, notTrue, aboard])
      expect(() => restore(serialize(bad.state))).toThrow(
        "Invalid Iron Curtain in snapshot",
      );
  });
});
