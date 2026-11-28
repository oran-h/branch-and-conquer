import { describe, expect, it } from "vitest";
import {
  BASE_BLAST_CHARGE_TICKS,
  BASE_BLAST_DAMAGE,
  BASE_BLAST_RADIUS,
  DEFINITIONS,
} from "@bac/content";
import {
  chargingBaseBlasts,
  createGame,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";

/**
 * A blue headquarters under siege, with no shooting so only the blast
 * changes health: enemy units inside and outside the zone, a friendly
 * Tank and Turret inside it, and a blue mine inside it.
 */
function siege() {
  const state = createGame();
  const hq = headquarters(state, 0)!;
  // Only the units placed below take part.
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const at = (dx: number, dy = 0) => ({ x: hq.x + dx, y: hq.y + dy });
  const place = (kind: Entity["kind"], owner: PlayerId, dx: number, dy = 0) => {
    const entity = spawnEntity(state, kind, owner, at(dx, dy));
    if (entity.weapon) entity.weapon.nextAttack = Number.MAX_SAFE_INTEGER;
    return entity;
  };
  const units = {
    sentinel: place("soldier", 1, 2 * TILE),
    tank: place("tank", 1, 0, 3 * TILE),
    edge: place("soldier", 1, 0, -(BASE_BLAST_RADIUS - 100)),
    outside: place("soldier", 1, BASE_BLAST_RADIUS + 600),
    friendlyTank: place("tank", 0, -2 * TILE),
    turret: place("turret", 0, 3 * TILE),
  };
  state.mines.push({ id: state.nextId++, owner: 0, tileX: 5, tileY: 11 });
  return { state, hq, units };
}

const blast = (state: GameState, playerId: PlayerId, headquartersId: number) =>
  submitCommand(state, {
    type: "base-blast",
    playerId,
    tick: state.tick,
    headquartersId,
  });

const steps = (state: GameState, count: number) => {
  for (let i = 0; i < count; i++) step(state);
};

const health = (state: GameState, id: number) =>
  state.entities.find((e) => e.id === id)?.health ?? 0;

describe("Base Blast", () => {
  it("charges, then damages every unit inside the zone once", () => {
    const { state, hq, units } = siege();
    const before = new Map(state.entities.map((e) => [e.id, e.health]));
    expect(blast(state, 0, hq.id)).toEqual({ ok: true });
    step(state);
    // The headquarters pays a quarter of its current health at the start.
    expect(hq.health).toBe(DEFINITIONS.headquarters.health * 0.75);
    expect(chargingBaseBlasts(state)).toHaveLength(1);
    // Nothing is damaged while it charges.
    steps(state, BASE_BLAST_CHARGE_TICKS - 2);
    for (const unit of Object.values(units))
      expect(health(state, unit.id)).toBe(before.get(unit.id));
    expect(state.events.some((e) => e.type === "base-blast")).toBe(false);
    const hqBefore = hq.health;
    step(state);
    expect(chargingBaseBlasts(state)).toEqual([]);
    expect(state.events.filter((e) => e.type === "base-blast")).toHaveLength(1);
    // Infantry inside the zone is destroyed; the Tank survives, badly hurt.
    expect(health(state, units.sentinel.id)).toBe(0);
    expect(health(state, units.edge.id)).toBe(0);
    expect(health(state, units.tank.id)).toBe(
      DEFINITIONS.tank.health - BASE_BLAST_DAMAGE,
    );
    // Friendly units are hit too; buildings, mines and headquarters are not.
    expect(health(state, units.friendlyTank.id)).toBe(
      DEFINITIONS.tank.health - BASE_BLAST_DAMAGE,
    );
    expect(health(state, units.turret.id)).toBe(before.get(units.turret.id));
    expect(hq.health).toBe(hqBefore);
    expect(state.mines).toHaveLength(1);
    // Outside the zone nothing changes.
    expect(health(state, units.outside.id)).toBe(before.get(units.outside.id));
    // It happens once.
    const after = new Map(state.entities.map((e) => [e.id, e.health]));
    steps(state, 3);
    for (const e of state.entities) expect(e.health).toBe(after.get(e.id));
  });

  it("reaches every mobile unit that can fire on the headquarters, except Artillery", () => {
    // A unit fires on the headquarters from its range plus the headquarters'
    // radius, measured from its center (inRange in combat.ts).
    const hqRadius = DEFINITIONS.headquarters.radius;
    for (const kind of Object.keys(DEFINITIONS) as Entity["kind"][]) {
      const def = DEFINITIONS[kind];
      if (!def.movement || !def.weapon || kind === "artillery") continue;
      expect(def.weapon.range + hqRadius, kind).toBeLessThan(BASE_BLAST_RADIUS);
    }
  });

  it("hits a flying Aircraft over the zone like any other unit", () => {
    const { state, hq } = siege();
    const plane = spawnEntity(state, "aircraft", 1, {
      x: hq.x + TILE,
      y: hq.y,
    });
    plane.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    expect(blast(state, 0, hq.id).ok).toBe(true);
    steps(state, BASE_BLAST_CHARGE_TICKS + 3);
    // The Attack Helicopter (#328) is tougher than one blast: it takes the
    // full damage like any other unit and survives with the rest.
    expect(DEFINITIONS.aircraft.health).toBeGreaterThan(BASE_BLAST_DAMAGE);
    expect(health(state, plane.id)).toBe(
      DEFINITIONS.aircraft.health - BASE_BLAST_DAMAGE,
    );
  });

  it("a helicopter the blast destroys falls like one that was shot down", () => {
    const { state, hq } = siege();
    const plane = spawnEntity(state, "aircraft", 1, {
      x: hq.x + TILE,
      y: hq.y,
    });
    plane.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    plane.health = BASE_BLAST_DAMAGE - 1;
    expect(blast(state, 0, hq.id).ok).toBe(true);
    steps(state, BASE_BLAST_CHARGE_TICKS + 3);
    expect(health(state, plane.id)).toBe(0);
    expect(state.wrecks.some((w) => w.id === plane.id)).toBe(true);
  });

  it("can be used once per match and only from your own headquarters", () => {
    const { state, hq } = siege();
    const red = headquarters(state, 1)!;
    expect(blast(state, 0, red.id)).toEqual({
      ok: false,
      reason: "Select your headquarters.",
    });
    expect(blast(state, 0, hq.id).ok).toBe(true);
    // A second command queued before the first is applied is refused.
    expect(blast(state, 0, hq.id)).toEqual({
      ok: false,
      reason: "The Base Blast has already been used.",
    });
    steps(state, BASE_BLAST_CHARGE_TICKS + 5);
    expect(blast(state, 0, hq.id).ok).toBe(false);
    // The other player still has its own.
    expect(blast(state, 1, red.id)).toEqual({ ok: true });
  });

  it("hits shields first, under the ordinary damage rules", () => {
    const { state, hq } = siege();
    const shielded = spawnEntity(state, "shielded-sentinel", 1, {
      x: hq.x + TILE,
      y: hq.y,
    });
    shielded.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    const { health: before, shield } = shielded;
    expect(shield).toBeGreaterThan(0);
    blast(state, 0, hq.id);
    steps(state, BASE_BLAST_CHARGE_TICKS + 1);
    expect(shielded.shield).toBe(Math.max(0, shield - BASE_BLAST_DAMAGE));
    expect(shielded.health).toBe(
      before - Math.max(0, BASE_BLAST_DAMAGE - shield),
    );
  });

  it("is hidden from the other player while its headquarters is unexplored", () => {
    const { state, hq } = siege();
    // Only the two headquarters remain far apart: Red sees nothing of Blue.
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    state.explored[1] = state.explored[1].map(() => 0);
    blast(state, 0, hq.id);
    step(state);
    expect(observe(state, 0).baseBlasts).toHaveLength(1);
    expect(observe(state, 1).baseBlasts).toHaveLength(0);
  });

  it("never destroys its own headquarters", () => {
    for (const start of [1, 3, 4, 101]) {
      const { state, hq } = siege();
      hq.health = start;
      expect(blast(state, 0, hq.id).ok).toBe(true);
      step(state);
      expect(hq.health).toBe(start - Math.floor(start / 4));
      expect(hq.health).toBeGreaterThan(0);
    }
  });

  it("does nothing when its headquarters is destroyed during the charge", () => {
    const { state, hq, units } = siege();
    expect(blast(state, 0, hq.id).ok).toBe(true);
    steps(state, 10);
    hq.health = 0;
    steps(state, BASE_BLAST_CHARGE_TICKS);
    expect(state.outcome).toBe("red");
    expect(health(state, units.tank.id)).toBe(DEFINITIONS.tank.health);
    expect(state.events.some((e) => e.type === "base-blast")).toBe(false);
  });

  it("replays identically and continues identically after a save mid-charge", () => {
    const run = (saveAt?: number) => {
      const fixture = siege(),
        hq = fixture.hq;
      let state = fixture.state;
      expect(blast(state, 0, hq.id).ok).toBe(true);
      for (let tick = 0; tick < BASE_BLAST_CHARGE_TICKS + 20; tick++) {
        if (tick === saveAt) state = restore(serialize(state));
        step(state);
      }
      return hashState(state);
    };
    const straight = run();
    expect(run()).toBe(straight);
    expect(run(BASE_BLAST_CHARGE_TICKS / 2)).toBe(straight);
  });

  it("restores a snapshot from before the Base Blast with none started", () => {
    const { state } = siege();
    const old = JSON.parse(serialize(state));
    delete old.baseBlasts;
    expect(restore(JSON.stringify(old)).baseBlasts).toEqual([]);
  });
});

describe("Base Blast snapshot restore", () => {
  /** A saved game 10 ticks into the blue blast, as plain JSON to corrupt. */
  function charging() {
    const fixture = siege();
    expect(blast(fixture.state, 0, fixture.hq.id).ok).toBe(true);
    steps(fixture.state, 10);
    return { ...fixture, saved: JSON.parse(serialize(fixture.state)) };
  }
  const restoreWith = (saved: GameState, baseBlasts: unknown) =>
    restore(JSON.stringify({ ...saved, baseBlasts }));

  it("rejects entries that are not blast records", () => {
    const { saved } = charging();
    const record = saved.baseBlasts[0]!;
    for (const entry of [null, 0, "blast", [], {}])
      expect(() => restoreWith(saved, [entry])).toThrow("Invalid Base Blasts");
    for (const field of ["owner", "headquartersId", "startTick"] as const) {
      const partial: Partial<typeof record> = { ...record };
      delete partial[field];
      expect(() => restoreWith(saved, [partial])).toThrow(
        "Invalid Base Blasts",
      );
    }
  });

  it("rejects a duplicated record, so one activation can't detonate twice", () => {
    const { saved, units } = charging();
    const record = saved.baseBlasts[0]!;
    expect(() => restoreWith(saved, [record, { ...record }])).toThrow(
      "Invalid Base Blasts",
    );
    // A second record for the same owner, even with another start tick.
    expect(() =>
      restoreWith(saved, [
        record,
        { ...record, startTick: record.startTick + 1 },
      ]),
    ).toThrow("Invalid Base Blasts");
    // The genuine single record still detonates once: 200, not 400.
    const restored = restoreWith(saved, [record]);
    steps(restored, BASE_BLAST_CHARGE_TICKS);
    expect(health(restored, units.tank.id)).toBe(
      DEFINITIONS.tank.health - BASE_BLAST_DAMAGE,
    );
    expect(restored.events.filter((e) => e.type === "base-blast")).toHaveLength(
      1,
    );
  });

  it("rejects an invalid owner, headquarters ID or start tick", () => {
    const { saved } = charging();
    const record = saved.baseBlasts[0]!;
    delete saved.mines[0]!.id;
    const bad = [
      { owner: 2 },
      { owner: -1 },
      { owner: "0" },
      { headquartersId: 0 },
      { headquartersId: -5 },
      { headquartersId: 1.5 },
      { headquartersId: String(record.headquartersId) },
      { headquartersId: saved.nextId },
      { startTick: -1 },
      { startTick: 2.5 },
      { startTick: Number.MAX_SAFE_INTEGER + 1 },
      { startTick: null },
      // A blast starts while a tick is applied, so it is always in the past.
      { startTick: saved.tick },
      { startTick: saved.tick + 50 },
    ];
    for (const change of bad)
      expect(() => restoreWith(saved, [{ ...record, ...change }])).toThrow(
        "Invalid Base Blasts",
      );
  });

  it("rejects a record whose existing headquarters isn't its owner's headquarters", () => {
    const { saved, state, units } = charging();
    const record = saved.baseBlasts[0]!;
    const redHq = headquarters(state, 1)!;
    // Red's record pointing at blue's headquarters, or at a Tank.
    expect(() => restoreWith(saved, [{ ...record, owner: 1 }])).toThrow(
      "Invalid Base Blasts",
    );
    expect(() =>
      restoreWith(saved, [{ ...record, headquartersId: redHq.id }]),
    ).toThrow("Invalid Base Blasts");
    expect(() =>
      restoreWith(saved, [{ ...record, headquartersId: units.tank.id }]),
    ).toThrow("Invalid Base Blasts");
  });

  it("keeps valid history: both owners, mid-charge, and a destroyed headquarters", () => {
    const { saved, state, hq, units } = charging();
    const record = saved.baseBlasts[0]!;
    const redHq = headquarters(state, 1)!;
    const red = { owner: 1, headquartersId: redHq.id, startTick: 3 };
    const both = restoreWith(saved, [record, red]);
    expect(both.baseBlasts).toEqual([record, red]);

    // Blue's spent blast whose headquarters has since been removed stays
    // in the history, and blue still can't start another one.
    const gone = JSON.parse(serialize(state));
    gone.entities = gone.entities.filter((e: Entity) => e.id !== hq.id);
    const restored = restore(JSON.stringify(gone));
    expect(restored.baseBlasts).toEqual([record]);
    expect(chargingBaseBlasts(restored)).toEqual([]);
    steps(restored, BASE_BLAST_CHARGE_TICKS);
    expect(health(restored, units.tank.id)).toBe(DEFINITIONS.tank.health);
  });
});
