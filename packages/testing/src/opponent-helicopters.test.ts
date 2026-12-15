import { describe, expect, it } from "vitest";
import {
  coverOf,
  desiredHelicopterCount,
  FIRST_HELICOPTER_TICK,
  helicopterCommands,
  SkirmishOpponent,
} from "@bac/computer-ai";
import { tileCenter } from "@bac/content";
import { type Entity, type EntityKind, type GameState } from "@bac/shared";
import {
  createGame,
  headquarters,
  observe,
  spawnEntity,
  submitCommand,
} from "@bac/simulation";
import { exploreAll } from "./explore";

/** The opponent's helicopters (#328 phase 2): production, raids, retreat. */

const RED = 1 as const;

/** A scouted map with the red side's army, at a tick the opponent plans on. */
function battlefield(tick: number, army: EntityKind[]): GameState {
  const s = exploreAll(createGame());
  s.tick = tick;
  s.players[RED].credits = 5000;
  const hq = headquarters(s, RED)!;
  // It runs its economy first: two Harvesters before any fighter.
  while (
    s.entities.filter((e) => e.owner === RED && e.kind === "harvester").length <
    2
  )
    spawnEntity(s, "harvester", RED, { x: hq.rally.x, y: hq.rally.y - 1200 });
  army.forEach((kind, i) => {
    const unit = spawnEntity(s, kind, RED, {
      x: hq.rally.x - (i % 4) * 600,
      y: hq.rally.y + Math.floor(i / 4) * 600,
    });
    unit.order = { type: "idle" };
  });
  return s;
}

const SIX = Array<EntityKind>(6).fill("soldier");

/** What the opponent queues at its headquarters on this tick. */
function produced(s: GameState): string[] {
  return new SkirmishOpponent()
    .commands(s, RED)
    .flatMap((c) => (c.type === "produce" ? [c.kind] : []));
}

/** Every command it issues is accepted by the rules. */
function allAccepted(s: GameState): boolean {
  return new SkirmishOpponent()
    .commands(s, RED)
    .every((command) => submitCommand(s, command).ok);
}

describe("how many helicopters the opponent wants", () => {
  it("wants none early or with a small army, then about one fighter in six", () => {
    expect(desiredHelicopterCount(12, [], FIRST_HELICOPTER_TICK - 20)).toBe(0);
    expect(desiredHelicopterCount(5, [], FIRST_HELICOPTER_TICK)).toBe(0);
    expect(desiredHelicopterCount(6, [], FIRST_HELICOPTER_TICK)).toBe(1);
    expect(desiredHelicopterCount(12, [], FIRST_HELICOPTER_TICK)).toBe(2);
  });

  it("answers the player's flyers with helicopters at once, up to a third of its army", () => {
    const s = createGame();
    const flyers = [0, 1, 2, 3].map((i) =>
      spawnEntity(s, "aircraft", 0, tileCenter(10 + i, 10)),
    );
    expect(desiredHelicopterCount(3, flyers.slice(0, 1), 0)).toBe(1);
    expect(desiredHelicopterCount(9, flyers, 0)).toBe(3);
  });
});

describe("what the opponent produces", () => {
  it("builds a helicopter once its army is large enough and the early game is over", () => {
    const army = [...SIX, "tank", "tank"] as EntityKind[];
    expect(produced(battlefield(FIRST_HELICOPTER_TICK, army))).toEqual([
      "aircraft",
    ]);
    // Before then it buys an ordinary unit: with the player's three
    // Sentinels in sight, that is an Attack Dog (#423).
    expect(produced(battlefield(FIRST_HELICOPTER_TICK - 20, army))).toEqual([
      "attack-dog",
    ]);
  });

  it("builds Flak Trucks first and then a helicopter before a Tank when it sees the player's flyers, even early", () => {
    const s = battlefield(200, ["soldier", "soldier", "soldier"]);
    const hq = headquarters(s, RED)!;
    spawnEntity(s, "aircraft", 0, { x: hq.x - 4000, y: hq.y + 4000 });
    expect(produced(s)).toEqual(["flak-truck"]);
    const covered = battlefield(200, [
      "soldier",
      "soldier",
      "soldier",
      "flak-truck",
      "flak-truck",
    ]);
    const coveredHq = headquarters(covered, RED)!;
    spawnEntity(covered, "aircraft", 0, {
      x: coveredHq.x - 4000,
      y: coveredHq.y + 4000,
    });
    expect(produced(covered)).toEqual(["aircraft"]);
  });

  it("still waits until it can pay, without buying a cheaper unit meanwhile", () => {
    const army = [...SIX, "tank", "tank"] as EntityKind[];
    const s = battlefield(FIRST_HELICOPTER_TICK, army);
    s.players[RED].credits = 300;
    expect(produced(s)).toEqual([]);
  });
});

/** The red helicopter and a blue Harvester it can see. */
function raid(tick: number) {
  const s = battlefield(tick, ["aircraft"]);
  const hq = headquarters(s, RED)!;
  const helicopter = s.entities.find(
    (e) => e.owner === RED && e.kind === "aircraft",
  )!;
  const harvester = spawnEntity(s, "harvester", 0, tileCenter(30, 20));
  return { s, hq, helicopter, harvester };
}

const plan = (s: GameState, _hq: Entity, threatened = false) =>
  helicopterCommands(
    observe(s, RED),
    RED,
    s.entities.filter((e) => e.owner === RED && e.kind === "aircraft"),
    threatened,
    s.tick,
  );

describe("how the opponent flies its helicopters", () => {
  it("sends an idle helicopter to attack the nearest Harvester it can see", () => {
    const { s, hq, helicopter, harvester } = raid(2000);
    const { commands, busy } = plan(s, hq);
    expect(commands).toEqual([
      expect.objectContaining({
        type: "attack",
        entityIds: [helicopter.id],
        targetId: harvester.id,
      }),
    ]);
    expect(busy).toEqual([helicopter]);
    expect(allAccepted(s)).toBe(true);
  });

  it("does not raid a Harvester on ground it has not explored", () => {
    const { s, hq } = raid(2000);
    s.explored[RED] = s.explored[RED].map(() => 0);
    expect(plan(s, hq).commands).toEqual([]);
  });

  it("does not raid while its own base is threatened", () => {
    const { s, hq } = raid(2000);
    expect(plan(s, hq, true).commands).toEqual([]);
  });

  it("keeps a damaged helicopter fighting instead of sending it home", () => {
    const { s, hq, helicopter, harvester } = raid(2000);
    helicopter.health = 20;
    expect(plan(s, hq).commands).toEqual([
      expect.objectContaining({ type: "attack", targetId: harvester.id }),
    ]);
  });

  it("hunts an enemy helicopter it can see before it raids a Harvester", () => {
    const { s, hq, helicopter } = raid(2000);
    const enemy = spawnEntity(s, "aircraft", 0, tileCenter(40, 30));
    const { commands, busy } = plan(s, hq);
    expect(commands).toEqual([
      expect.objectContaining({
        type: "attack",
        entityIds: [helicopter.id],
        targetId: enemy.id,
      }),
    ]);
    expect(busy).toEqual([helicopter]);
    expect(allAccepted(s)).toBe(true);
  });

  it("hunts an enemy helicopter even while its base is threatened", () => {
    const { s, hq } = raid(2000);
    const enemy = spawnEntity(s, "aircraft", 0, tileCenter(40, 30));
    expect(plan(s, hq, true).commands).toEqual([
      expect.objectContaining({ type: "attack", targetId: enemy.id }),
    ]);
  });

  it("does not hunt an Anti-Tank Drone, which cannot shoot a helicopter", () => {
    const { s, hq, harvester } = raid(2000);
    spawnEntity(s, "anti-tank-drone", 0, tileCenter(40, 30));
    expect(plan(s, hq).commands).toEqual([
      expect.objectContaining({ type: "attack", targetId: harvester.id }),
    ]);
  });
});

describe("smarter raids: it avoids targets it sees are defended", () => {
  /** A blue unit near the raid's Harvester at (30, 20). */
  const guard = (s: GameState, kind: EntityKind, x: number, y: number) => {
    const e = spawnEntity(s, kind, 0, tileCenter(x, y));
    e.order = { type: "idle" };
    return e;
  };

  it("counts a Flak Truck or Turret next to a target as cover, but not ground-only units or distant AA", () => {
    const { s, harvester } = raid(2000);
    const seen = () => observe(s, RED);
    expect(coverOf(seen(), RED, harvester)).toBe(0);
    guard(s, "flak-truck", 31, 20);
    expect(coverOf(seen(), RED, harvester)).toBe(1);
    guard(s, "flak-truck", 35, 20);
    expect(coverOf(seen(), RED, harvester)).toBe(1);
    const turret = guard(s, "turret", 30, 22);
    expect(coverOf(seen(), RED, harvester)).toBe(2);
    turret.construction = 100;
    expect(coverOf(seen(), RED, harvester)).toBe(1);
    // Sentinels and Tanks cannot shoot a helicopter (#429): no cover.
    guard(s, "soldier", 29, 20);
    guard(s, "tank", 31, 21);
    expect(coverOf(seen(), RED, harvester)).toBe(1);
  });

  it("does not count a defender it has not seen", () => {
    const { s, harvester } = raid(2000);
    const flak = guard(s, "flak-truck", 31, 20);
    const index = (t: Entity) =>
      Math.floor(t.y / 1000) * s.map.width + Math.floor(t.x / 1000);
    s.explored[RED][index(flak)] = 0;
    expect(coverOf(observe(s, RED), RED, harvester)).toBe(0);
  });

  it("raids an unguarded Harvester rather than a nearer guarded one", () => {
    const { s, hq, harvester } = raid(2000);
    guard(s, "flak-truck", 31, 20);
    const far = spawnEntity(s, "harvester", 0, tileCenter(20, 40));
    expect(plan(s, hq).commands).toEqual([
      expect.objectContaining({ type: "attack", targetId: far.id }),
    ]);
    expect(harvester.id).not.toBe(far.id);
  });

  it("does not send one helicopter at a Harvester a Flak Truck guards, but sends two", () => {
    const { s, hq, harvester } = raid(2000);
    // The only Harvester it can raid (otherwise it would pick an unguarded one).
    s.entities = s.entities.filter(
      (e) => e.kind !== "harvester" || e.owner === RED || e.id === harvester.id,
    );
    guard(s, "flak-truck", 31, 20);
    expect(plan(s, hq)).toEqual({ commands: [], busy: [] });
    const second = spawnEntity(s, "aircraft", RED, tileCenter(56, 10));
    second.order = { type: "idle" };
    expect(plan(s, hq).commands).toEqual([
      expect.objectContaining({ type: "attack", targetId: harvester.id }),
    ]);
  });

  it("does not hunt a helicopter that sits over a Turret, and raids instead", () => {
    const { s, hq, harvester } = raid(2000);
    spawnEntity(s, "aircraft", 0, tileCenter(40, 30));
    guard(s, "turret", 40, 31);
    expect(plan(s, hq).commands).toEqual([
      expect.objectContaining({ type: "attack", targetId: harvester.id }),
    ]);
  });
});

describe("raids on every kind of gatherer", () => {
  it("raids a Heavy Harvester too", () => {
    const { s, hq, harvester } = raid(2000);
    s.entities = s.entities.filter(
      (e) => e.kind !== "harvester" || e.owner === RED,
    );
    const heavy = spawnEntity(s, "heavy-harvester", 0, tileCenter(30, 20));
    expect(harvester.kind).toBe("harvester");
    expect(plan(s, hq).commands).toEqual([
      expect.objectContaining({ type: "attack", targetId: heavy.id }),
    ]);
  });
});
