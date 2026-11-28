import { describe, expect, it } from "vitest";
import type {
  EntityKind,
  GameState,
  PlayerId,
  UnitDefinition,
} from "@bac/shared";
import {
  DEFINITIONS,
  HARVEST_TICKS,
  crystalCreditValue,
  validateDefinitions,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE } from "@bac/shared";
import { ownEverything } from "./territory-helpers";

// The Crystal Extractor (#350): a building that mines one crystal field by
// itself, claiming it so no second extractor can.

const EXTRACTOR = DEFINITIONS["crystal-extractor"];
const RULES = EXTRACTOR.extractor!;

const withKind = (kind: EntityKind, change: Partial<UnitDefinition>) => ({
  ...DEFINITIONS,
  [kind]: { ...DEFINITIONS[kind], ...change },
});

/** An explored match where `owner` owns the ground and can afford anything. */
function match(owner: PlayerId = 0) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[owner]!.fill(1);
  ownEverything(state, owner);
  state.players[owner].credits = 100_000;
  return state;
}

/** A legal extractor site next to field `index`, and that field. */
function siteBy(state: GameState, owner: PlayerId, index: number) {
  const field = state.map.deposits.filter((d) => !d.salvage)[index]!;
  const fx = Math.floor(field.x / TILE),
    fy = Math.floor(field.y / TILE);
  for (let r = 1; r <= RULES.rangeTiles; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (siteCheck(state, owner, "crystal-extractor", fx + dx, fy + dy).ok)
          return { field, tileX: fx + dx, tileY: fy + dy };
  throw new Error("no site");
}

const build = (
  state: GameState,
  owner: PlayerId,
  tileX: number,
  tileY: number,
) =>
  submitCommand(state, {
    type: "build",
    playerId: owner,
    tick: state.tick,
    buildingKind: "crystal-extractor",
    tileX,
    tileY,
  });

const extractors = (state: GameState) =>
  state.entities.filter((e) => e.kind === "crystal-extractor");

/** Builds an extractor by field `index` and steps until it is finished. */
function built(owner: PlayerId = 0, index = 0) {
  const state = match(owner);
  const { field, tileX, tileY } = siteBy(state, owner, index);
  expect(build(state, owner, tileX, tileY)).toEqual({ ok: true });
  step(state);
  const extractor = extractors(state)[0]!;
  while (extractor.construction > 0) step(state);
  return { state, field, extractor, tileX, tileY };
}

describe("the Crystal Extractor's definition (#350)", () => {
  it("is a building that mines a field in reach, and refuses rules that make no sense", () => {
    expect(EXTRACTOR.category).toBe("building");
    expect(EXTRACTOR.behavior).toBe("extract");
    expect(RULES).toEqual({ amount: 10, intervalTicks: 40, rangeTiles: 2 });
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
    for (const extractor of [
      { amount: 0, intervalTicks: 60, rangeTiles: 2 },
      { amount: 10, intervalTicks: 1.5, rangeTiles: 2 },
      { amount: 10, intervalTicks: 60, rangeTiles: -1 },
    ])
      expect(() =>
        validateDefinitions(withKind("crystal-extractor", { extractor })),
      ).toThrow("Invalid crystal-extractor.extractor");
    expect(() =>
      validateDefinitions(
        withKind("crystal-extractor", { extractor: undefined }),
      ),
    ).toThrow("Invalid crystal-extractor.extractor");
    expect(() =>
      validateDefinitions(withKind("refinery", { extractor: RULES })),
    ).toThrow("Invalid refinery.extractor");
  });
});

describe("placing a Crystal Extractor (#350)", () => {
  it.each([0, 1] as const)(
    "claims the nearest free field when placed and refuses a second on it (owner %i)",
    (owner) => {
      const state = match(owner);
      const { field, tileX, tileY } = siteBy(state, owner, owner === 0 ? 2 : 3);
      expect(build(state, owner, tileX, tileY)).toEqual({ ok: true });
      step(state);
      const [first] = extractors(state);
      expect(first!.extractsDepositId).toBe(field.id);
      expect(first!.construction).toBeGreaterThan(0);
      // Still under construction, the field is already taken.
      state.players[owner].nextBuildTick = state.tick;
      const fx = Math.floor(field.x / TILE),
        fy = Math.floor(field.y / TILE);
      const refusals = new Set<string>();
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const check = siteCheck(
            state,
            owner,
            "crystal-extractor",
            fx + dx,
            fy + dy,
          );
          if (!check.ok) refusals.add(check.reason);
        }
      expect(refusals).toContain(
        "Another Crystal Extractor already mines that field.",
      );
    },
  );

  it("refuses a site with no crystal field in reach", () => {
    const state = match(0);
    const hqTile = state.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 0,
    )!;
    const far = siteCheck(
      state,
      0,
      "crystal-extractor",
      Math.floor(hqTile.x / TILE) + 4,
      Math.floor(hqTile.y / TILE) - 6,
    );
    expect(far).toEqual({
      ok: false,
      reason: "Build the Crystal Extractor within 2 tiles of a crystal field.",
    });
  });
});

describe("a Crystal Extractor at work (#350)", () => {
  it.each([0, 1] as const)(
    "turns exactly what its field loses into credits and gathered (owner %i)",
    (owner) => {
      const { state, field, extractor } = built(owner, owner === 0 ? 2 : 3);
      const player = state.players[owner];
      const start = {
        amount: field.amount,
        credits: player.credits,
        gathered: player.gathered,
      };
      for (let i = 0; i < RULES.intervalTicks * 5; i++) step(state);
      const taken = start.amount - field.amount;
      expect(taken).toBe(RULES.amount * 5);
      const earned = crystalCreditValue(taken, field.tier ?? "standard");
      expect(player.credits - start.credits).toBe(earned);
      expect(player.gathered - start.gathered).toBe(earned);
      expect(extractor.extractsDepositId).toBe(field.id);
    },
  );

  it("pays a rich field's bonus", () => {
    const { state, field } = built(0, 2);
    field.tier = "rich";
    const credits = state.players[0].credits;
    for (let i = 0; i < RULES.intervalTicks; i++) step(state);
    expect(state.players[0].credits - credits).toBe(
      crystalCreditValue(RULES.amount, "rich"),
    );
  });

  it("takes the last crystals, then stands depleted without moving to another field", () => {
    const { state, field, extractor } = built(0, 2);
    field.amount = 7;
    const credits = state.players[0].credits;
    for (let i = 0; i < RULES.intervalTicks * 3; i++) step(state);
    expect(field.amount).toBe(0);
    expect(state.players[0].credits - credits).toBe(
      crystalCreditValue(7, field.tier ?? "standard"),
    );
    expect(extractor.extractsDepositId).toBe(field.id);
    expect(state.entities).toContain(extractor);
  });

  it("mines nothing while under construction, and finishes depleted if its field ran out", () => {
    const state = match(0);
    const { field, tileX, tileY } = siteBy(state, 0, 2);
    build(state, 0, tileX, tileY);
    step(state);
    const extractor = extractors(state)[0]!;
    const amount = field.amount;
    for (let i = 0; i < RULES.intervalTicks * 2; i++) step(state);
    expect(extractor.construction).toBeGreaterThan(0);
    expect(field.amount).toBe(amount);
    field.amount = 0;
    while (extractor.construction > 0) step(state);
    const credits = state.players[0].credits;
    for (let i = 0; i < RULES.intervalTicks * 2; i++) step(state);
    expect(state.players[0].credits).toBe(credits);
  });

  it("shares its field with a Harvester first come, first served, in id order", () => {
    const { state, field, extractor } = built(0, 2);
    // A Harvester (a higher id) at the field, about to take a load on the
    // same tick as the extractor, with only one load left.
    const harvester = spawnEntity(state, "harvester", 0, {
      x: field.x,
      y: field.y + 600,
    });
    harvester.order = { type: "harvest", depositId: field.id };
    harvester.harvestProgress = HARVEST_TICKS - 1;
    extractor.harvestProgress = RULES.intervalTicks - 1;
    field.amount = RULES.amount;
    const credits = state.players[0].credits;
    step(state);
    expect(field.amount).toBe(0);
    expect(state.players[0].credits - credits).toBe(
      crystalCreditValue(RULES.amount, field.tier ?? "standard"),
    );
    expect(harvester.cargo).toBe(0);
  });

  it("replays to the same state", () => {
    const run = () => {
      const { state } = built(0, 2);
      for (let i = 0; i < 400; i++) step(state);
      return hashState(state);
    };
    expect(run()).toBe(run());
  });
});

describe("selling, losing and rebuilding a Crystal Extractor (#350)", () => {
  it("releases its field when sold, so a new one can claim it", () => {
    const { state, field, extractor, tileX, tileY } = built(0, 2);
    expect(
      submitCommand(state, {
        type: "sell",
        playerId: 0,
        tick: state.tick,
        entityIds: [extractor.id],
      }),
    ).toEqual({ ok: true });
    step(state);
    expect(extractors(state)).toHaveLength(0);
    state.players[0].nextBuildTick = state.tick;
    expect(build(state, 0, tileX, tileY)).toEqual({ ok: true });
    step(state);
    expect(extractors(state)[0]!.extractsDepositId).toBe(field.id);
  });

  it("releases its field when destroyed", () => {
    const { state, field, extractor, tileX, tileY } = built(0, 2);
    extractor.health = 0;
    step(state);
    expect(extractors(state)).toHaveLength(0);
    state.players[0].nextBuildTick = state.tick;
    expect(siteCheck(state, 0, "crystal-extractor", tileX, tileY).ok).toBe(
      true,
    );
    expect(field.amount).toBeGreaterThan(0);
  });
});

describe("a Crystal Extractor in a snapshot (#350)", () => {
  it("keeps mining after a restore exactly as before", () => {
    const { state } = built(1, 3);
    for (let i = 0; i < 90; i++) step(state);
    const copy = restore(serialize(state));
    for (let i = 0; i < 200; i++) {
      step(state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("rejects claims the game could not have made", () => {
    const { state, extractor } = built(0, 2);
    const text = serialize(state);
    const tamper = (change: (s: GameState) => void) => () => {
      const copy = JSON.parse(text) as GameState;
      change(copy);
      return restore(JSON.stringify(copy));
    };
    const own = (s: GameState) =>
      s.entities.find((e) => e.id === extractor.id)!;
    expect(tamper(() => {})).not.toThrow();
    const otherField = state.map.deposits.find(
      (d) => !d.salvage && d.id !== extractor.extractsDepositId,
    )!;
    for (const change of [
      (s: GameState) => delete own(s).extractsDepositId,
      (s: GameState) => (own(s).extractsDepositId = 9999),
      (s: GameState) => (own(s).extractsDepositId = 1.5),
      // A second extractor on the same field.
      (s: GameState) => s.entities.push({ ...own(s), id: s.nextId++ }),
      // A claim on something that is not an extractor.
      (s: GameState) =>
        (s.entities.find((e) => e.kind === "headquarters")!.extractsDepositId =
          otherField.id),
    ])
      expect(tamper(change)).toThrow("Invalid crystal extractor in snapshot");
  });
});

describe("a Crystal Extractor and territory rights (#350, #365)", () => {
  /** Steps `ticks` times, holding the field's tile for `holder` each tick. */
  function stepHeld(
    state: GameState,
    tile: number,
    holder: PlayerId,
    ticks: number,
  ) {
    for (let i = 0; i < ticks; i++) {
      state.territory!.owner[tile] = holder;
      step(state);
    }
  }

  it.each([0, 1] as const)(
    "pauses while its field is enemy ground and resumes without losing or duplicating crystals (owner %i)",
    (owner) => {
      const { state, field, extractor } = built(owner, owner === 0 ? 2 : 3);
      const enemy = (1 - owner) as PlayerId;
      const tile =
        Math.floor(field.y / TILE) * state.map.width +
        Math.floor(field.x / TILE);
      const player = state.players[owner];
      const amount = field.amount,
        credits = player.credits,
        gathered = player.gathered;
      // Due to take a load next tick, but the field has just been lost.
      extractor.harvestProgress = RULES.intervalTicks - 1;
      stepHeld(state, tile, enemy, RULES.intervalTicks * 3);
      expect(field.amount).toBe(amount);
      expect(player.credits).toBe(credits);
      expect(player.gathered).toBe(gathered);
      // Regained: a full interval later it takes exactly one load.
      stepHeld(state, tile, owner, RULES.intervalTicks);
      const taken = amount - field.amount;
      expect(taken).toBe(RULES.amount);
      const earned = crystalCreditValue(taken, field.tier ?? "standard");
      expect(player.credits - credits).toBe(earned);
      expect(player.gathered - gathered).toBe(earned);
    },
  );

  it("refuses a site whose only field in reach is enemy ground", () => {
    const state = match(0);
    const { field, tileX, tileY } = siteBy(state, 0, 2);
    state.territory!.owner[
      Math.floor(field.y / TILE) * state.map.width + Math.floor(field.x / TILE)
    ] = 1;
    expect(siteCheck(state, 0, "crystal-extractor", tileX, tileY)).toEqual({
      ok: false,
      reason: "That crystal field is in enemy territory.",
    });
  });
});
