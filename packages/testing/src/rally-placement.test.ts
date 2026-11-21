import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  siteCheck,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { advance } from "./index";

const REASON = "Move the rally point before building here.";

const rallyTile = (s: GameState, owner: PlayerId) => {
  const { rally } = headquarters(s, owner)!;
  return { x: Math.floor(rally.x / TILE), y: Math.floor(rally.y / TILE) };
};

const build = (s: GameState, owner: PlayerId, x: number, y: number) =>
  submitCommand(s, {
    type: "build",
    playerId: owner,
    tick: s.tick,
    buildingKind: "turret",
    tileX: x,
    tileY: y,
  });

const setRally = (s: GameState, owner: PlayerId, x: number, y: number) =>
  submitCommand(s, {
    type: "set-rally",
    playerId: owner,
    tick: s.tick,
    headquartersId: headquarters(s, owner)!.id,
    destination: tileCenter(x, y),
  });

const queueSentinels = (s: GameState, owner: PlayerId, count: number) => {
  for (let i = 0; i < count; i++)
    expect(
      submitCommand(s, {
        type: "produce",
        playerId: owner,
        tick: s.tick,
        kind: "soldier",
        headquartersId: headquarters(s, owner)!.id,
      }).ok,
    ).toBe(true);
};

const turrets = (s: GameState) => s.entities.filter((e) => e.kind === "turret");

const recruits = (s: GameState, before: Set<number>, owner: PlayerId) =>
  s.entities.filter(
    (e) => !before.has(e.id) && e.owner === owner && e.kind === "soldier",
  );

describe("building near the rally point", () => {
  it.each([0, 1] as const)(
    "refuses a building on player %s's current rally tile without changing anything",
    (owner) => {
      const s = createGame();
      s.players[owner].credits = 5000;
      const flag = rallyTile(s, owner);
      // The placement preview and the command share one rule and reason.
      expect(siteCheck(s, owner, "turret", flag.x, flag.y)).toEqual({
        ok: false,
        reason: REASON,
      });
      const before = hashState(s);
      expect(build(s, owner, flag.x, flag.y)).toEqual({
        ok: false,
        reason: REASON,
      });
      // No credits, cooldown, entity or queued command was touched.
      expect(hashState(s)).toBe(before);
      step(s);
      expect(turrets(s)).toHaveLength(0);
      expect(s.players[owner].credits).toBe(5000);
      expect(s.players[owner].nextBuildTick).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    "still allows player %s to build on the tile beside the flag",
    (owner) => {
      const s = createGame();
      s.players[owner].credits = 5000;
      const flag = rallyTile(s, owner);
      expect(build(s, owner, flag.x, flag.y + 1).ok).toBe(true);
      step(s);
      expect(turrets(s)).toHaveLength(1);
    },
  );

  it("only protects the owner's own flag", () => {
    const s = createGame();
    const blue = rallyTile(s, 0);
    // Red's flag sits far outside blue's build radius, so the rule never has
    // to judge another player's flag; blue's own flag is the only one inside.
    expect(siteCheck(s, 0, "turret", blue.x, blue.y).ok).toBe(false);
    expect(siteCheck(s, 1, "turret", blue.x, blue.y)).toEqual({
      ok: false,
      reason: "Too far from your headquarters.",
    });
  });

  it("keeps recruits usable: a build on the flag while they walk there is refused", () => {
    // The #77 reproduction: four Sentinels queued, then a Turret on the flag
    // while the first is still on its way. The refused build must leave the
    // match exactly as if nobody had tried it. Each recruit can settle in its own formation slot.
    const match = () => {
      const s = createGame();
      s.players[0].credits = 100_000;
      queueSentinels(s, 0, 4);
      advance(s, 100);
      return s;
    };
    const s = match(),
      untouched = match();
    const before = new Set(createGame().entities.map((e) => e.id));
    const flag = rallyTile(s, 0);
    expect(build(s, 0, flag.x, flag.y)).toEqual({ ok: false, reason: REASON });
    advance(s, 1500);
    advance(untouched, 1500);
    expect(hashState(s)).toBe(hashState(untouched));
    expect(turrets(s)).toHaveLength(0);
    const units = recruits(s, before, 0);
    expect(units).toHaveLength(4);
    // Gathered in separate slots near the flag rather than blocked by a building.
    const centre = headquarters(s, 0)!.rally;
    for (const unit of units) {
      expect(unit.order.type).toBe("idle");
      expect(Math.hypot(unit.x - centre.x, unit.y - centre.y)).toBeLessThan(
        4 * TILE,
      );
    }
  });

  it("allows the old flag tile once the flag moves, and new recruits gather at the new flag", () => {
    const s = createGame();
    s.players[0].credits = 100_000;
    const old = rallyTile(s, 0);
    expect(setRally(s, 0, old.x, old.y + 3).ok).toBe(true);
    step(s);
    expect(build(s, 0, old.x, old.y).ok).toBe(true);
    step(s);
    expect(turrets(s)).toHaveLength(1);
    const before = new Set(s.entities.map((e) => e.id));
    queueSentinels(s, 0, 3);
    advance(s, 1200);
    const units = recruits(s, before, 0);
    expect(units).toHaveLength(3);
    const centre = headquarters(s, 0)!.rally;
    expect(centre).toEqual(tileCenter(old.x, old.y + 3));
    for (const unit of units) {
      expect(unit.order.type).toBe("idle");
      expect(Math.hypot(unit.x - centre.x, unit.y - centre.y)).toBeLessThan(
        4 * TILE,
      );
    }
  });

  it("rechecks at execution: a flag moved onto the site earlier in the same tick refuses the build at no cost", () => {
    const s = createGame();
    s.players[0].credits = 5000;
    const site = rallyTile(s, 0);
    site.y += 2;
    // Both commands validate against the current flag; the rally change runs
    // first, so the build must be refused when it executes.
    expect(setRally(s, 0, site.x, site.y).ok).toBe(true);
    expect(build(s, 0, site.x, site.y).ok).toBe(true);
    step(s);
    expect(rallyTile(s, 0)).toEqual(site);
    expect(turrets(s)).toHaveLength(0);
    expect(s.players[0].credits).toBe(5000);
    expect(s.players[0].nextBuildTick).toBe(0);
  });

  it("redirects a recruit to a tile next to a building placed on its old rally destination", () => {
    const s = createGame();
    s.players[0].credits = 100_000;
    const before = new Set(s.entities.map((e) => e.id));
    // Keep this boundary case outside the production exits reserved by #48.
    const hq = headquarters(s, 0)!;
    expect(
      setRally(s, 0, Math.floor(hq.x / TILE) + 5, Math.floor(hq.y / TILE)).ok,
    ).toBe(true);
    step(s);
    const old = rallyTile(s, 0);
    queueSentinels(s, 0, 1);
    advance(s, 100);
    const [walking] = recruits(s, before, 0);
    expect(walking?.order).toEqual({
      type: "attack-move",
      destination: tileCenter(old.x, old.y),
    });
    expect(setRally(s, 0, old.x, old.y + 3).ok).toBe(true);
    step(s);
    expect(build(s, 0, old.x, old.y).ok).toBe(true);
    step(s);
    const order = walking!.order;
    expect(order.type).toBe("attack-move");
    if (order.type !== "attack-move") throw new Error("Expected attack-move");
    expect(
      Math.abs(Math.floor(order.destination.x / TILE) - old.x) +
        Math.abs(Math.floor(order.destination.y / TILE) - old.y),
    ).toBe(1);
    advance(s, 200);
    expect(walking!.order.type).toBe("idle");
    expect(Math.floor(walking!.x / TILE)).toBe(
      Math.floor(order.destination.x / TILE),
    );
    expect(Math.floor(walking!.y / TILE)).toBe(
      Math.floor(order.destination.y / TILE),
    );
  });

  it("continues identically from a snapshot taken after a refused build", () => {
    const s = createGame();
    s.players[0].credits = 5000;
    queueSentinels(s, 0, 2);
    const flag = rallyTile(s, 0);
    expect(build(s, 0, flag.x, flag.y).ok).toBe(false);
    step(s);
    const resumed = restore(serialize(s));
    advance(s, 600);
    advance(resumed, 600);
    expect(serialize(resumed)).toBe(serialize(s));
  });
});
