import { describe, expect, it } from "vitest";
import {
  SCATTERED_AIRSTRIKE_COST,
  airstrikeDuration,
  tileCenter,
} from "@bac/content";
import type { PlayerId } from "@bac/shared";
import {
  createGame,
  headquarters,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";

const targets = [
  { tileX: 10, tileY: 14 },
  { tileX: 13, tileY: 10 },
  { tileX: 10, tileY: 16 },
];

describe("Scattered Airstrike", () => {
  it.each([0, 1] as const)(
    "charges once and hits all marked tiles for player %i after restoring",
    (owner: PlayerId) => {
      const s = createGame();
      s.entities = s.entities.filter((e) => e.kind === "headquarters");
      s.players[owner].credits = SCATTERED_AIRSTRIKE_COST;
      const headquartersId = headquarters(s, owner)!.id;
      expect(
        submitCommand(s, {
          type: "scattered-airstrike",
          playerId: owner,
          headquartersId,
          tick: s.tick,
          targets,
        }),
      ).toEqual({ ok: true });
      expect(
        submitCommand(s, {
          type: "airstrike",
          playerId: owner,
          headquartersId,
          tick: s.tick,
          tileX: 10,
          tileY: 14,
        }).ok,
      ).toBe(false);
      step(s);
      expect(s.players[owner].credits).toBe(0);
      expect(s.airstrikes[0]?.tileY).toBe(13);
      const restored = restore(serialize(s));
      const impacts = [];
      for (let i = 0; i < airstrikeDuration(restored.map.width); i++) {
        step(restored);
        for (const event of restored.events)
          if (
            event.type === "airstrike-impact" &&
            event.tick === restored.tick - 1
          )
            impacts.push(event.to);
      }
      expect(impacts).toHaveLength(3);
      expect(impacts).toEqual(
        expect.arrayContaining(
          targets.map(({ tileX, tileY }) => tileCenter(tileX, tileY)),
        ),
      );
    },
  );

  it("rejects duplicate, fractional, out-of-range and unaffordable targets without charging", () => {
    const s = createGame();
    const headquartersId = headquarters(s, 0)!.id;
    const order = {
      type: "scattered-airstrike",
      playerId: 0,
      headquartersId,
      tick: s.tick,
    };
    s.players[0].credits = SCATTERED_AIRSTRIKE_COST;
    for (const invalid of [
      targets.slice(0, 2),
      [targets[0], targets[0], targets[2]],
      [...targets.slice(0, 2), { tileX: 17, tileY: 16 }],
      [...targets.slice(0, 2), { tileX: 11.5, tileY: 16 }],
      [...targets.slice(0, 2), { tileX: -1, tileY: 16 }],
    ])
      expect(submitCommand(s, { ...order, targets: invalid }).ok).toBe(false);
    expect(s.players[0].credits).toBe(SCATTERED_AIRSTRIKE_COST);
    s.players[0].credits--;
    expect(submitCommand(s, { ...order, targets }).ok).toBe(false);
    expect(s.commands).toHaveLength(0);
  });
});
