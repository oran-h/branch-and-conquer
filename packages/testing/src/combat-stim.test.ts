import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  STIM_PRICES,
  STIM_TICKS,
  stimmedCooldown,
  tileCenter,
} from "@bac/content";
import type { Entity, EntityKind, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  isStimmed,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
  weaponCooldown,
} from "@bac/simulation";
import { exploreAll } from "./explore";

// Combat Stim (#349): selected ground armed units fire 1.3x faster for 10 s.

const GROUND_ARMED: EntityKind[] = [
  "soldier",
  "shielded-sentinel",
  "medic",
  "rpg-soldier",
  "grenadier",
  "tank",
  "artillery",
];

function field(credits = 5000): GameState {
  const s = exploreAll(createGame(1));
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  s.players[0].credits = credits;
  s.players[1].credits = credits;
  return s;
}

function place(
  s: GameState,
  kind: EntityKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  const e = spawnEntity(s, kind, owner, tileCenter(x, y));
  e.order = { type: "idle" };
  return e;
}

const stim = (s: GameState, owner: PlayerId, entityIds: number[]) =>
  submitCommand(s, {
    type: "combat-stim",
    playerId: owner,
    tick: s.tick,
    entityIds,
  });

describe("Combat Stim prices and rate", () => {
  it("prices exactly the seven ground armed units at a third of their cost, at most 100", () => {
    expect(Object.keys(STIM_PRICES).sort()).toEqual([...GROUND_ARMED].sort());
    for (const kind of GROUND_ARMED)
      expect(STIM_PRICES[kind], kind).toBe(
        Math.min(100, Math.round(DEFINITIONS[kind].cost / 3 / 5) * 5),
      );
    expect(STIM_PRICES.soldier).toBe(30);
    expect(STIM_PRICES.tank).toBe(100);
    expect(STIM_PRICES.artillery).toBe(100);
  });

  it("fires 1.3x as often: the cooldown times 10/13, rounded up to whole ticks", () => {
    expect(stimmedCooldown(15)).toBe(12);
    expect(stimmedCooldown(20)).toBe(16);
    expect(stimmedCooldown(45)).toBe(35);
    expect(stimmedCooldown(160)).toBe(124);
    expect(STIM_TICKS).toBe(200);
  });
});

describe("who a Combat Stim boosts", () => {
  it("boosts only the player's own ground armed units and charges their total once", () => {
    const s = field();
    const squad = GROUND_ARMED.map((kind, i) => place(s, kind, 0, 10 + i, 10));
    const skipped = [
      place(s, "gunboat", 0, 10, 14),
      place(s, "aircraft", 0, 12, 14),
      place(s, "harvester", 0, 14, 14),
    ];
    const before = s.players[0].credits;
    expect(
      stim(
        s,
        0,
        [...squad, ...skipped].map((e) => e.id),
      ).ok,
    ).toBe(true);
    step(s);
    for (const e of squad) expect(isStimmed(s, e), e.kind).toBe(true);
    for (const e of skipped) expect(isStimmed(s, e), e.kind).toBe(false);
    const total = GROUND_ARMED.reduce((sum, k) => sum + STIM_PRICES[k]!, 0);
    expect(before - s.players[0].credits).toBe(total);
  });

  it("refuses enemy units and leaves both sides' credits alone", () => {
    const s = field();
    const enemy = place(s, "soldier", 1, 20, 10);
    const credits = s.players.map((p) => p.credits);
    expect(stim(s, 0, [enemy.id]).ok).toBe(false);
    step(s);
    expect(isStimmed(s, enemy)).toBe(false);
    expect(s.players.map((p) => p.credits)).toEqual(credits);
  });

  it("refuses a selection with nothing it can boost, without spending", () => {
    const s = field();
    const boat = place(s, "gunboat", 0, 10, 14);
    const result = validateCommand(s, {
      type: "combat-stim",
      playerId: 0,
      tick: s.tick,
      entityIds: [boat.id],
    });
    expect(result.ok).toBe(false);
  });

  it("counts a duplicated unit once", () => {
    const s = field();
    const a = place(s, "soldier", 0, 10, 10);
    const before = s.players[0].credits;
    expect(stim(s, 0, [a.id, a.id, a.id]).ok).toBe(true);
    step(s);
    expect(before - s.players[0].credits).toBe(STIM_PRICES.soldier);
  });

  it("boosts and charges only the units that are not already boosted", () => {
    const s = field();
    const a = place(s, "soldier", 0, 10, 10);
    const b = place(s, "tank", 0, 11, 10);
    stim(s, 0, [a.id]);
    step(s);
    const before = s.players[0].credits;
    const aEnds = a.stimUntil;
    expect(stim(s, 0, [a.id, b.id]).ok).toBe(true);
    step(s);
    expect(before - s.players[0].credits).toBe(STIM_PRICES.tank);
    // The running boost is not refreshed.
    expect(a.stimUntil).toBe(aEnds);
    expect(isStimmed(s, b)).toBe(true);
  });

  it("refuses to boost a squad that is all boosted, and a second identical order in the queue", () => {
    const s = field();
    const a = place(s, "soldier", 0, 10, 10);
    expect(stim(s, 0, [a.id]).ok).toBe(true);
    // Still queued: the same unit cannot be bought twice.
    expect(stim(s, 0, [a.id]).ok).toBe(false);
    step(s);
    expect(stim(s, 0, [a.id]).ok).toBe(false);
  });

  it("reserves each unit's cost once across overlapping queued boosts", () => {
    const s = field(3 * STIM_PRICES.soldier!);
    const a = place(s, "soldier", 0, 10, 10);
    const b = place(s, "soldier", 0, 11, 10);
    const c = place(s, "soldier", 0, 12, 10);
    expect(stim(s, 0, [a.id]).ok).toBe(true);
    expect(stim(s, 0, [a.id, b.id]).ok).toBe(true);
    expect(stim(s, 0, [c.id]).ok).toBe(true);
    step(s);
    expect([a, b, c].every((unit) => isStimmed(s, unit))).toBe(true);
    expect(s.players[0].credits).toBe(0);
  });

  it("is all or nothing: a squad the player cannot pay for in full is not boosted", () => {
    const s = field(STIM_PRICES.soldier! + STIM_PRICES.tank! - 1);
    const a = place(s, "soldier", 0, 10, 10);
    const b = place(s, "tank", 0, 11, 10);
    const credits = s.players[0].credits;
    expect(stim(s, 0, [a.id, b.id])).toEqual({
      ok: false,
      reason: "Not enough credits.",
    });
    step(s);
    expect(isStimmed(s, a) || isStimmed(s, b)).toBe(false);
    expect(s.players[0].credits).toBe(credits);
  });

  it("checks again when the order runs: credits spent meanwhile cancel it without charging", () => {
    const s = field();
    const a = place(s, "soldier", 0, 10, 10);
    expect(stim(s, 0, [a.id]).ok).toBe(true);
    s.players[0].credits = STIM_PRICES.soldier! - 1;
    step(s);
    expect(isStimmed(s, a)).toBe(false);
    expect(s.players[0].credits).toBe(STIM_PRICES.soldier! - 1);
  });

  it("is a legal order for the computer opponent under the same rules", () => {
    const s = field();
    const red = place(s, "soldier", 1, 40, 10);
    const before = s.players[1].credits;
    expect(stim(s, 1, [red.id]).ok).toBe(true);
    step(s);
    expect(isStimmed(s, red)).toBe(true);
    expect(before - s.players[1].credits).toBe(STIM_PRICES.soldier);
  });

  it("records an activation event on each boosted unit, for the shockwave", () => {
    const s = field();
    const a = place(s, "soldier", 0, 10, 10);
    const b = place(s, "soldier", 0, 11, 10);
    stim(s, 0, [a.id, b.id]);
    step(s);
    const ids = s.events
      .filter((e) => e.type === "combat-stim")
      .map((e) => e.entityId);
    expect(ids.sort()).toEqual([a.id, b.id].sort());
  });
});

describe("a boosted unit's fire rate", () => {
  it("reloads 1.3x faster while boosted and normally again after 10 seconds", () => {
    const s = field();
    const a = place(s, "soldier", 0, 10, 10);
    const base = DEFINITIONS.soldier.weapon!.cooldown;
    expect(weaponCooldown(s, a)).toBe(base);
    stim(s, 0, [a.id]);
    step(s);
    expect(weaponCooldown(s, a)).toBe(stimmedCooldown(base));
    expect(a.stimUntil).toBe(s.tick - 1 + STIM_TICKS);
    while (s.tick < a.stimUntil!) step(s);
    expect(isStimmed(s, a)).toBe(false);
    expect(weaponCooldown(s, a)).toBe(base);
  });

  it("gives no free shot: activating keeps the time of the next shot", () => {
    const s = field();
    const a = place(s, "soldier", 0, 10, 10);
    a.weapon!.nextAttack = s.tick + 9;
    stim(s, 0, [a.id]);
    step(s);
    expect(a.weapon!.nextAttack).toBe(s.tick - 1 + 9);
  });

  it("fires faster in a fight: shots come every boosted cooldown", () => {
    const s = field();
    const a = place(s, "soldier", 0, 10, 10);
    const target = place(s, "soldier", 1, 12, 10);
    target.maxHealth = target.health = 1e6;
    target.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    stim(s, 0, [a.id]);
    const shots: number[] = [];
    for (let i = 0; i < 80; i++) {
      step(s);
      for (const e of s.events)
        if (e.type === "shot" && e.entityId === a.id && e.tick === s.tick - 1)
          shots.push(e.tick);
    }
    const gaps = shots.slice(1).map((t, i) => t - shots[i]!);
    expect(gaps.length).toBeGreaterThan(3);
    for (const gap of gaps) expect(gap).toBe(stimmedCooldown(15));
  });

  it("also speeds a boosted Medic's healing rhythm", () => {
    const s = field();
    const medic = place(s, "medic", 0, 10, 10);
    stim(s, 0, [medic.id]);
    step(s);
    expect(weaponCooldown(s, medic)).toBe(
      stimmedCooldown(DEFINITIONS.medic.weapon!.cooldown),
    );
  });
});

describe("Combat Stim in replays and snapshots", () => {
  function play(s: GameState) {
    const a = place(s, "soldier", 0, 10, 10);
    const b = place(s, "soldier", 0, 10, 11);
    place(s, "soldier", 1, 13, 10);
    stim(s, 0, [a.id, b.id]);
    for (let i = 0; i < 60; i++) step(s);
  }

  it("plays the same commands to the same state", () => {
    const one = field(),
      two = field();
    play(one);
    play(two);
    expect(hashState(one)).toBe(hashState(two));
  });

  it("continues identically from a snapshot taken during a boost", () => {
    const s = field();
    play(s);
    const copy = restore(serialize(s));
    for (let i = 0; i < 200; i++) {
      step(s);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(s));
  });

  it("loads an older snapshot without the boost field, and rejects a corrupt one", () => {
    const s = field();
    place(s, "soldier", 0, 10, 10);
    expect(() => restore(serialize(s))).not.toThrow();
    const corrupt = JSON.parse(serialize(s));
    corrupt.entities.at(-1).stimUntil = -5;
    expect(() => restore(JSON.stringify(corrupt))).toThrow();
  });
});
