import { describe, expect, it } from "vitest";
import {
  AIRSTRIKE_COST,
  AIRSTRIKE_DAMAGE,
  airstrikeDuration,
  aircraftColumn,
  BUILD_COOLDOWN_TICKS,
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
  tileCenter,
} from "@bac/content";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import {
  canTarget,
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
import { advance } from "./index";

const DOME = DEFINITIONS["iron-dome"];

/** A battlefield with only the two headquarters, for isolated scenarios. */
function emptyGame(): GameState {
  const s = createGame();
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return s;
}

const dome = (s: GameState, owner: PlayerId, x: number, y: number): Entity =>
  spawnEntity(s, "iron-dome", owner, tileCenter(x, y));

function harvester(s: GameState, owner: PlayerId, x: number, y: number) {
  const unit = spawnEntity(s, "harvester", owner, tileCenter(x, y));
  unit.order = { type: "idle" };
  return unit;
}

/** Player 0 orders an airstrike centred on a tile; its missiles land on x - 1, x and x + 1. */
function strike(s: GameState, tileX: number, tileY: number): void {
  s.players[0].credits = AIRSTRIKE_COST;
  expect(
    submitCommand(s, {
      type: "airstrike",
      tick: s.tick,
      playerId: 0,
      headquartersId: headquarters(s, 0)!.id,
      tileX,
      tileY,
    }).ok,
  ).toBe(true);
}

/** Runs a whole pass and returns the interception events, one per interception. */
function runPass(s: GameState) {
  const seen = new Map<string, GameState["events"][number]>();
  for (let i = 0; i < airstrikeDuration(s.map.width) + 5; i++) {
    step(s);
    for (const e of s.events)
      if (e.type === "airstrike-intercepted")
        seen.set(`${e.tick}:${e.entityId}`, e);
  }
  return [...seen.values()];
}

const damageTaken = (e: Entity) => e.maxHealth - e.health;

describe("Iron Dome content", () => {
  it("is a defensive building that can only hit the air", () => {
    expect(DOME.category).toBe("building");
    expect(DOME.behavior).toBe("defense");
    expect(DOME.targets).toEqual(["air"]);
    expect(CONSTRUCTIBLE_KINDS).toContain("iron-dome");
    // One shot destroys an Aircraft.
    expect(DOME.damage).toBeGreaterThanOrEqual(DEFINITIONS.aircraft.health);
  });

  it("hits harder than every other weapon that can shoot the air", () => {
    for (const [kind, def] of Object.entries(DEFINITIONS))
      if (
        kind !== "iron-dome" &&
        canTarget({ kind: kind as never }, { kind: "aircraft" })
      )
        expect(DOME.damage).toBeGreaterThan(def.damage);
  });

  it("may target an Aircraft but nothing on the ground", () => {
    const owner = { kind: "iron-dome" } as const;
    expect(canTarget(owner, { kind: "aircraft" })).toBe(true);
    for (const kind of [
      "soldier",
      "tank",
      "shielded-sentinel",
      "harvester",
      "headquarters",
      "turret",
      "sniper-tower",
      "iron-dome",
    ] as const)
      expect(canTarget(owner, { kind })).toBe(false);
  });
});

describe("building an Iron Dome", () => {
  // Sites inside each headquarters' build radius on the current map: the
  // blue headquarters is at tile (8, 37) and the red one at (63, 10).
  it.each([
    [0, 12, 33],
    [1, 59, 14],
  ] as const)(
    "player %s builds one with the same command, cost and cooldown as other buildings",
    (owner, x, y) => {
      const s = createGame();
      const credits = s.players[owner].credits;
      expect(
        submitCommand(s, {
          type: "build",
          playerId: owner,
          tick: s.tick,
          buildingKind: "iron-dome",
          tileX: x,
          tileY: y,
        }),
      ).toEqual({ ok: true });
      step(s);
      const built = s.entities.find(
        (e) => e.kind === "iron-dome" && e.owner === owner,
      );
      expect(built).toMatchObject({
        x: x * TILE + TILE / 2,
        y: y * TILE + TILE / 2,
        construction: DOME.buildTicks - 1,
      });
      expect(s.players[owner].credits).toBe(credits - DOME.cost);
      expect(s.players[owner].nextBuildTick).toBe(BUILD_COOLDOWN_TICKS);
    },
  );

  it("uses the same placement rules as a Turret", () => {
    const s = createGame();
    const outcomes = new Set<string>();
    for (const [x, y] of [
      [10, 37], // too close to the headquarters
      [30, 37], // outside the build radius
      [12, 33], // legal
    ] as const) {
      const check = siteCheck(s, 0, "iron-dome", x, y);
      expect(check).toEqual(siteCheck(s, 0, "turret", x, y));
      outcomes.add(JSON.stringify(check));
    }
    // The three sites really are three different outcomes, one of them legal.
    expect(outcomes.size).toBe(3);
    expect(siteCheck(s, 0, "iron-dome", 12, 33)).toEqual({ ok: true });
  });
});

describe("Iron Dome against aircraft", () => {
  it("destroys an Aircraft in range with a single shot", () => {
    const s = emptyGame();
    dome(s, 1, 20, 10);
    const aircraft = spawnEntity(s, "aircraft", 0, tileCenter(23, 10));
    aircraft.order = { type: "idle" };
    const shots = new Set<number>();
    for (let i = 0; i < 40; i++) {
      step(s);
      for (const e of s.events)
        if (e.type === "shot" && e.owner === 1) shots.add(e.tick);
    }
    expect(shots.size).toBe(1);
    expect(s.entities.some((e) => e.id === aircraft.id && e.health > 0)).toBe(
      false,
    );
  });

  it("shoots an Aircraft in range and ignores a nearer ground unit", () => {
    const s = emptyGame();
    const battery = dome(s, 1, 20, 10);
    const sentinel = spawnEntity(s, "soldier", 0, tileCenter(19, 10));
    sentinel.order = { type: "idle" };
    const aircraft = spawnEntity(s, "aircraft", 0, tileCenter(23, 10));
    aircraft.order = { type: "idle" };
    advance(s, 40);
    expect(aircraft.health).toBeLessThan(aircraft.maxHealth);
    // The Sentinel was nearer and in range the whole time, but never targeted.
    expect(sentinel.health).toBe(sentinel.maxHealth);
    expect(battery.health).toBeGreaterThan(0);
  });

  it("never fires at a ground unit on its own", () => {
    const s = emptyGame();
    dome(s, 1, 20, 10);
    const sentinel = spawnEntity(s, "soldier", 0, tileCenter(18, 10));
    sentinel.order = { type: "idle" };
    // The Sentinel attacks the dome; the dome never answers it.
    let domeShots = 0;
    for (let i = 0; i < 60; i++) {
      step(s);
      domeShots += s.events.filter(
        (e) => e.type === "shot" && e.owner === 1 && e.tick === s.tick - 1,
      ).length;
    }
    expect(domeShots).toBe(0);
    expect(sentinel.health).toBe(sentinel.maxHealth);
  });
});

describe("Iron Dome against airstrikes", () => {
  // A pass centred on tile (20, 10) drops on tiles 19, 20 and 21, six ticks
  // apart, with the first missile released 126 ticks after the plane enters.
  // Harvesters stand under all three and every dome is within six tiles of
  // the plane's row.
  function scenario(domes: number) {
    const s = emptyGame();
    const batteries = (
      [
        [17, 8],
        [17, 12],
        [23, 10],
      ] as const
    )
      .slice(0, domes)
      .map(([x, y]) => dome(s, 1, x, y));
    const targets = [19, 20, 21].map((x) => harvester(s, 1, x, 10));
    strike(s, 20, 10);
    return { s, batteries, targets };
  }

  it("lets every missile through when there is no dome", () => {
    const { s, targets } = scenario(0);
    expect(runPass(s)).toHaveLength(0);
    for (const t of targets) expect(damageTaken(t)).toBe(AIRSTRIKE_DAMAGE);
  });

  it("destroys the whole plane with one shot before any missile is released", () => {
    const { s, batteries, targets } = scenario(1);
    step(s);
    const startTick = s.airstrikes[0]!.startTick;
    const intercepts = runPass(s);
    expect(intercepts).toHaveLength(1);
    // The strike is over and none of the three missiles did anything.
    expect(s.airstrikes).toHaveLength(0);
    for (const t of targets) expect(damageTaken(t)).toBe(0);
    const [event] = intercepts;
    expect(event).toMatchObject({
      entityId: batteries[0]!.id,
      owner: 1,
      from: { x: batteries[0]!.x, y: batteries[0]!.y },
    });
    // It hit the plane on its row, within range, before the first release.
    expect(event!.to.y).toBe(10.5 * TILE);
    expect(
      Math.hypot(event!.to.x - batteries[0]!.x, event!.to.y - batteries[0]!.y),
    ).toBeLessThanOrEqual(DOME.range);
    expect(event!.tick - startTick).toBeLessThan(126);
  });

  it("starts the reload at the shot", () => {
    const { s, batteries } = scenario(1);
    let tick = -1;
    for (let i = 0; i < airstrikeDuration(s.map.width) && tick < 0; i++) {
      step(s);
      const hit = s.events.find((e) => e.type === "airstrike-intercepted");
      if (hit) tick = hit.tick;
    }
    expect(tick).toBeGreaterThan(0);
    expect(batteries[0]!.nextAttack).toBe(tick + DOME.cooldown);
  });

  it("needs only one dome: extra domes do not fire at a plane that is already gone", () => {
    const { s, batteries } = scenario(3);
    expect(runPass(s)).toHaveLength(1);
    expect(batteries.filter((b) => b.nextAttack > 0)).toHaveLength(1);
  });

  it("needs the plane on ground its owner has explored, like every weapon", () => {
    // Baseline: the tick on which the dome shoots.
    const first = scenario(1);
    const [shot] = runPass(first.s);
    // Same pass, but the defender's exploration is wiped just before that
    // tick: the dome cannot see the plane for one tick, then shoots.
    const { s } = scenario(1);
    advance(s, shot!.tick);
    s.explored[1].fill(0);
    step(s);
    expect(s.events.some((e) => e.type === "airstrike-intercepted")).toBe(
      false,
    );
    expect(s.airstrikes).toHaveLength(1);
    step(s);
    const late = s.events.find((e) => e.type === "airstrike-intercepted");
    expect(late?.tick).toBe(shot!.tick + 1);
    // The shot plane's record stays until the pass would have ended.
    expect(s.airstrikes).toHaveLength(1);
  });

  it("does nothing for a plane that never comes within range", () => {
    const s = emptyGame();
    const far = dome(s, 1, 20, 20);
    const targets = [19, 20, 21].map((x) => harvester(s, 1, x, 10));
    // The row is ten tiles from the dome, beyond a six tile range.
    expect(Math.abs(far.y - 10.5 * TILE)).toBeGreaterThan(DOME.range);
    strike(s, 20, 10);
    expect(runPass(s)).toHaveLength(0);
    for (const t of targets) expect(damageTaken(t)).toBe(AIRSTRIKE_DAMAGE);
  });

  it("shoots the plane where it is, not above the target tile", () => {
    const { s, batteries } = scenario(1);
    const [event] = runPass(s);
    const column = event!.to.x / TILE;
    // The plane is still west of the target tile when it is hit.
    expect(column).toBeLessThan(19);
    expect(aircraftColumn(0, s.map.width, 0)).toBeLessThan(column);
    expect(batteries[0]!.facing).toBeCloseTo(
      Math.atan2(event!.to.y - batteries[0]!.y, event!.to.x - batteries[0]!.x),
    );
  });

  it("does not protect against the owner's own airstrike", () => {
    const s = emptyGame();
    dome(s, 0, 17, 8);
    const targets = [19, 20, 21].map((x) => harvester(s, 1, x, 10));
    strike(s, 20, 10);
    expect(runPass(s)).toHaveLength(0);
    for (const t of targets) expect(damageTaken(t)).toBe(AIRSTRIKE_DAMAGE);
  });

  it("does nothing while it is still under construction", () => {
    const s = emptyGame();
    const site = dome(s, 1, 17, 8);
    site.construction = 10000;
    const targets = [19, 20, 21].map((x) => harvester(s, 1, x, 10));
    strike(s, 20, 10);
    expect(runPass(s)).toHaveLength(0);
    for (const t of targets) expect(damageTaken(t)).toBe(AIRSTRIKE_DAMAGE);
  });

  it("does nothing once it has been destroyed", () => {
    const s = emptyGame();
    const battery = dome(s, 1, 17, 8);
    battery.health = 0;
    const targets = [19, 20, 21].map((x) => harvester(s, 1, x, 10));
    strike(s, 20, 10);
    expect(runPass(s)).toHaveLength(0);
    for (const t of targets) expect(damageTaken(t)).toBe(AIRSTRIKE_DAMAGE);
  });

  it("continues identically after a snapshot is restored mid-pass", () => {
    const { s } = scenario(2);
    advance(s, 40);
    const copy = restore(serialize(s));
    expect(hashState(copy)).toBe(hashState(s));
    const rest = airstrikeDuration(s.map.width);
    advance(s, rest);
    advance(copy, rest);
    expect(hashState(copy)).toBe(hashState(s));
    expect(s.airstrikes).toHaveLength(0);
    expect(s.entities.filter((e) => e.kind === "harvester")).toHaveLength(3);
    for (const h of s.entities.filter((e) => e.kind === "harvester"))
      expect(damageTaken(h)).toBe(0);
  });
});
