import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { advance } from "./index";

const REASON = "Mine occupies this tile.";

/** A tile beside the owner's rally flag that is otherwise a legal Turret site. */
const site = (s: GameState, owner: PlayerId) => {
  const { rally } = headquarters(s, owner)!;
  return { x: Math.floor(rally.x / TILE), y: Math.floor(rally.y / TILE) + 1 };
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

const turrets = (s: GameState) => s.entities.filter((e) => e.kind === "turret");

/** Plants a real mine with a Sentinel, then lets the Sentinel leave the tile. */
const plantMine = (s: GameState, owner: PlayerId, x: number, y: number) => {
  const sentinel = spawnEntity(s, "soldier", owner, tileCenter(x, y));
  expect(
    submitCommand(s, {
      type: "place-mine",
      playerId: owner,
      tick: s.tick,
      sentinelId: sentinel.id,
    }).ok,
  ).toBe(true);
  step(s);
  expect(s.mines).toContainEqual({
    id: expect.any(Number),
    owner,
    tileX: x,
    tileY: y,
  });
  s.entities = s.entities.filter((e) => e.id !== sentinel.id);
};

describe("building on a mine tile (#90)", () => {
  it.each([
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 0],
  ] as const)(
    "refuses player %s building on a mine owned by player %s without changing anything",
    (builder, mineOwner) => {
      const s = createGame();
      s.players[builder].credits = 5000;
      const { x, y } = site(s, builder);
      // The site is legal until a mine is there, so only the mine can refuse it.
      expect(siteCheck(s, builder, "turret", x, y).ok).toBe(true);
      s.mines.push({ owner: mineOwner, tileX: x, tileY: y });

      // The placement preview and the command share one rule and reason.
      expect(siteCheck(s, builder, "turret", x, y)).toEqual({
        ok: false,
        reason: REASON,
      });
      const before = hashState(s);
      expect(build(s, builder, x, y)).toEqual({ ok: false, reason: REASON });
      // No credits, cooldown, entity or queued command was touched.
      expect(hashState(s)).toBe(before);
      step(s);
      expect(turrets(s)).toHaveLength(0);
      expect(s.players[builder].credits).toBeGreaterThanOrEqual(5000);
      expect(s.players[builder].nextBuildTick).toBe(0);
    },
  );

  it("still allows the tiles beside a mine", () => {
    const s = createGame();
    s.players[0].credits = 5000;
    const { x, y } = site(s, 0);
    s.mines.push({ owner: 0, tileX: x, tileY: y });
    expect(build(s, 0, x, y + 1).ok).toBe(true);
    step(s);
    expect(turrets(s)).toHaveLength(1);
    expect(s.mines).toEqual([{ owner: 0, tileX: x, tileY: y }]);
  });

  it("refuses a Turret over a mine planted by a real Sentinel", () => {
    const s = createGame();
    s.players[0].credits = 5000;
    const { x, y } = site(s, 0);
    plantMine(s, 0, x, y);
    // The Sentinel is gone, so the mine is the only thing in the way.
    expect(build(s, 0, x, y)).toEqual({ ok: false, reason: REASON });
    expect(s.mines).toHaveLength(1);
  });

  it("rechecks at execution: a mine that appears after the build was accepted refuses it at no cost", () => {
    const s = createGame();
    s.players[0].credits = 5000;
    const { x, y } = site(s, 0);
    // The tile is clear when the command is submitted, so it is accepted.
    expect(build(s, 0, x, y).ok).toBe(true);
    // A mine lands on the tile before the queued build executes.
    s.mines.push({ owner: 1, tileX: x, tileY: y });
    // Measured after the mine is in place, so nothing but the build can
    // change the comparison.
    const credits = s.players[0].credits;

    step(s);

    expect(turrets(s)).toHaveLength(0);
    // Harvesting may add credits, but no build cost was taken.
    expect(s.players[0].credits).toBeGreaterThanOrEqual(credits);
    expect(s.players[0].nextBuildTick).toBe(0);
    expect(s.mines).toEqual([{ owner: 1, tileX: x, tileY: y }]);
  });

  it("makes the tile buildable again once an enemy triggers the mine", () => {
    const s = createGame();
    s.players[0].credits = 5000;
    const { x, y } = site(s, 0);
    plantMine(s, 0, x, y);
    expect(build(s, 0, x, y).ok).toBe(false);

    const intruder = spawnEntity(s, "soldier", 1, tileCenter(x, y));
    step(s);
    expect(s.mines).toHaveLength(0);
    s.entities = s.entities.filter((e) => e.id !== intruder.id);

    expect(build(s, 0, x, y).ok).toBe(true);
    step(s);
    expect(turrets(s)).toHaveLength(1);
  });

  it("continues identically from a snapshot taken after a refused build", () => {
    const s = createGame();
    s.players[0].credits = 5000;
    const { x, y } = site(s, 0);
    plantMine(s, 0, x, y);
    expect(build(s, 0, x, y).ok).toBe(false);
    step(s);
    const resumed = restore(serialize(s));
    advance(s, 600);
    advance(resumed, 600);
    expect(serialize(resumed)).toBe(serialize(s));
  });
});
