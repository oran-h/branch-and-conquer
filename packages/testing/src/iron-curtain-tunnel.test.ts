import { describe, expect, it } from "vitest";
import { IRON_CURTAIN_TICKS } from "@bac/content";
import { TILE } from "@bac/shared";
import {
  hashState,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { applyDamage } from "../../simulation/src/entities";
import { OWNERS } from "./iron-curtain-helpers";
import { entrant, tunnelGame } from "./tunnel-fixtures";

// Going underground through a shared tunnel leaves the field (#423), so it
// ends an Iron Curtain (#810) like boarding a transport or strongpoint.

/** `owner`'s Sentinel beside a finished tunnel, protected by a real cast, then sent in. */
function protectedEntrant(owner: (typeof OWNERS)[number]) {
  const game = tunnelGame(owner);
  const { unit, command } = entrant(game, owner, 0);
  const { s } = game;
  s.players[owner].credits = 2000;
  expect(
    submitCommand(s, {
      type: "iron-curtain",
      playerId: owner,
      tick: s.tick,
      headquartersId: s.entities.find(
        (e) => e.owner === owner && e.kind === "headquarters",
      )!.id,
      tileX: Math.floor(unit.x / TILE),
      tileY: Math.floor(unit.y / TILE),
    }),
  ).toEqual({ ok: true });
  step(s);
  expect(unit.ironCurtain).toBe(true);
  expect(submitCommand(s, { ...command, tick: s.tick })).toEqual({ ok: true });
  for (let i = 0; i < 200 && !unit.tunnel; i++) step(s);
  expect(unit.tunnel).toBeDefined();
  // Still well inside the curtain's ten seconds.
  const cast = s.ironCurtains.find((c) => c.owner === owner)!;
  expect(s.tick).toBeLessThan(cast.startTick + IRON_CURTAIN_TICKS);
  return { s, unit };
}

describe("an Iron Curtain and a shared tunnel (#810)", () => {
  it.each(OWNERS)(
    "ends when the unit goes underground, so ordinary damage applies there (owner %i)",
    (owner) => {
      const { unit } = protectedEntrant(owner);
      expect(unit.ironCurtain).toBeUndefined();
      const health = unit.health;
      applyDamage(unit, 10);
      expect(unit.health).toBe(health - 10);
    },
  );

  it.each(OWNERS)(
    "continues identically from a save made underground (owner %i)",
    (owner) => {
      const { s } = protectedEntrant(owner);
      const copy = restore(serialize(s));
      for (const state of [s, copy])
        for (let i = 0; i < IRON_CURTAIN_TICKS; i++) step(state);
      expect(hashState(copy)).toBe(hashState(s));
    },
  );

  it.each(OWNERS)(
    "rejects a snapshot with a protected unit underground (owner %i)",
    (owner) => {
      const { s, unit } = protectedEntrant(owner);
      expect(() => restore(serialize(s))).not.toThrow();
      unit.ironCurtain = true;
      expect(() => restore(serialize(s))).toThrow(
        "Invalid Iron Curtain in snapshot",
      );
    },
  );
});
