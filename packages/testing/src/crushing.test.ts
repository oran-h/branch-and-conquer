import { describe, expect, it, vi } from "vitest";
import {
  DEFINITIONS,
  findBridgeSpans,
  isInfantry,
  tileCenter,
} from "@bac/content";
import type { Entity, EntityKind, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  spawnEntity,
  submitCommand,
  step,
  observe,
  serialize,
  restore,
  hashState,
} from "@bac/simulation";
import {
  crushPositions,
  resolveCrushing,
} from "../../simulation/src/systems/crushing";
import { occupiedTiles } from "../../simulation/src/systems/movement";
import { EventFeed } from "../../../apps/web/src/game/event-feed";
import { pinOnHit } from "../../simulation/src/systems/pin";

function scenario(owner: PlayerId = 0, kind: EntityKind = "soldier") {
  const state = createGame(42);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  for (let y = 14; y <= 28; y++)
    for (let x = 14; x <= 35; x++) {
      state.map.terrain[y * state.map.width + x] = 0;
      state.map.elevation![y * state.map.width + x] = 1;
      const mirror =
        (state.map.height - 1 - y) * state.map.width + state.map.width - 1 - x;
      state.map.terrain[mirror] = 0;
      state.map.elevation![mirror] = 1;
    }
  // Only the bridge tiles left outside the cleared area remain spans (#594).
  state.bridges = findBridgeSpans(state.map);
  const tank = spawnEntity(state, "tank", owner, tileCenter(20, 20));
  const victim = spawnEntity(state, kind, owner === 0 ? 1 : 0, {
    x: tank.x + 500,
    y: tank.y,
  });
  for (const e of [tank, victim]) {
    if (owner === 1) {
      e.x = state.map.width * 1000 - e.x;
      e.y = state.map.height * 1000 - e.y;
    }
    e.order = { type: "hold-position" };
    if (e.weapon) e.weapon.nextAttack = 1000;
  }
  return { state, tank, victim };
}

function move(
  state: GameState,
  unit: Entity,
  destination = { x: unit.x + (unit.owner === 0 ? 4000 : -4000), y: unit.y },
) {
  expect(
    submitCommand(state, {
      type: "move",
      playerId: unit.owner,
      tick: state.tick,
      entityIds: [unit.id],
      destination,
    }).ok,
  ).toBe(true);
}
const ticks = (s: GameState, n: number) => {
  for (let i = 0; i < n; i++) step(s);
};

describe("Tank contact crushing (#755)", () => {
  it("kills every foot-soldier kind including shields once, for both owners and storage orders", () => {
    const infantry = (Object.keys(DEFINITIONS) as EntityKind[]).filter(
      isInfantry,
    );
    for (const owner of [0, 1] as const)
      for (const reverse of [false, true])
        for (const kind of infantry) {
          const { state, tank, victim } = scenario(owner, kind);
          const hit = vi.fn();
          const lost = state.players[victim.owner].lost;
          move(state, tank);
          if (reverse) state.entities.reverse();
          step(state, { owner: victim.owner, hit });
          expect(victim.health, kind).toBe(0);
          expect(victim.shield).toBe(0);
          expect(victim.camouflagedUntil).toBe(0);
          expect(state.entities.some((e) => e.id === victim.id)).toBe(false);
          expect(state.players[victim.owner].lost - lost).toBe(1);
          expect(
            state.events
              .filter((e) => e.type === "crushed")
              .map((e) => e.entityId),
          ).toEqual([victim.id]);
          expect(hit).toHaveBeenCalledOnce();
        }
  });

  it("requires movement and body contact regardless of storage order", () => {
    for (const reverse of [false, true])
      for (const mode of ["stationary", "near-miss"] as const) {
        const { state, tank, victim } = scenario();
        if (mode === "stationary") victim.x = tank.x + 100;
        else {
          victim.y += 600;
          move(state, tank);
        }
        if (reverse) state.entities.reverse();
        ticks(state, 5);
        expect(state.entities).toContain(victim);
        expect(victim.health).toBe(victim.maxHealth);
        expect(state.events.some((e) => e.type === "crushed")).toBe(false);
      }
  });

  it("detects contact between tick endpoints using both trajectories, with symmetric escape and Dog-pin controls", () => {
    const radius = DEFINITIONS.tank.radius + DEFINITIONS.soldier.radius;
    for (const owner of [0, 1] as const)
      for (const reverse of [false, true]) {
        // A shallow graze: neither endpoint overlaps, but the swept bodies do.
        const { state, tank, victim } = scenario(owner);
        const direction = owner === 0 ? 1 : -1;
        victim.x = tank.x + direction * 55;
        victim.y = tank.y + direction * (radius - 1);
        const before = crushPositions(state);
        tank.x += direction * 55;
        victim.x -= direction * 55;
        if (reverse) state.entities.reverse();
        expect(
          Math.hypot(tank.x - victim.x, tank.y - victim.y),
        ).toBeGreaterThan(radius);
        resolveCrushing(state, before);
        expect(victim.health).toBe(0);

        for (const pinned of [false, true]) {
          const trial = scenario(owner);
          move(trial.state, trial.tank);
          move(trial.state, trial.victim, {
            x: trial.victim.x + direction * 4000,
            y: trial.victim.y,
          });
          if (pinned) {
            const dog = spawnEntity(
              trial.state,
              "attack-dog",
              owner,
              tileCenter(30, 20),
            );
            dog.order = { type: "hold-position" };
            pinOnHit(trial.state, dog, trial.victim);
          }
          if (reverse) trial.state.entities.reverse();
          ticks(trial.state, 5);
          expect(trial.victim.health === 0).toBe(pinned);
        }
      }
  });

  it("keeps friendly, entrenched and non-infantry blocking and leaves contained units safe", () => {
    for (const mode of [
      "friendly",
      "trench",
      "dog",
      "vehicle",
      "air",
      "tunnel",
      "passenger",
    ] as const) {
      const { state, tank, victim } = scenario(
        0,
        mode === "dog"
          ? "attack-dog"
          : mode === "vehicle"
            ? "attack-jeep"
            : mode === "air"
              ? "aircraft"
              : "soldier",
      );
      if (mode === "friendly") victim.owner = tank.owner;
      if (mode === "trench")
        state.trenches.push({ owner: victim.owner, tileX: 21, tileY: 20 });
      if (mode === "tunnel") victim.tunnel = { id: 999, entry: 0, progress: 0 };
      if (mode === "passenger") {
        state.entities = state.entities.filter((e) => e !== victim);
        const transport = spawnEntity(
          state,
          "troop-transport",
          victim.owner,
          tileCenter(30, 20),
        );
        victim.order = { type: "idle" };
        transport.passengers = [victim];
      }
      move(state, tank);
      const before = crushPositions(state);
      // Keep containment fixtures out of unrelated transit processing.
      if (mode === "tunnel" || mode === "passenger") {
        tank.x += 55;
        resolveCrushing(state, before);
      } else step(state);
      expect(victim.health, mode).toBe(victim.maxHealth);
      expect(state.events.some((e) => e.type === "crushed")).toBe(false);
      if (["friendly", "trench", "dog", "vehicle"].includes(mode))
        expect(occupiedTiles(state, tank).has(20 * state.map.width + 21)).toBe(
          true,
        );
    }
  });

  it("preserves terrain, cliff and building barriers and does not grant other vehicles crushing", () => {
    for (const blocker of [
      "rock",
      "water",
      "cliff",
      "building",
      "non-tank",
    ] as const) {
      const { state, tank, victim } = scenario();
      tank.x = 20990;
      victim.x = 21200;
      if (blocker === "building")
        spawnEntity(state, "turret", 1, tileCenter(21, 20));
      else if (blocker === "non-tank") tank.kind = "attack-jeep";
      else {
        state.map.terrain[20 * state.map.width + 21] =
          blocker === "rock" ? 1 : blocker === "water" ? 2 : 0;
        if (blocker === "cliff")
          state.map.elevation![20 * state.map.width + 21] = 2;
      }
      move(state, tank);
      step(state);
      expect(victim.health, blocker).toBe(victim.maxHealth);
      expect(tank.x).toBeLessThan(21000);
      expect(state.events.some((e) => e.type === "crushed")).toBe(false);
    }
  });

  it("deduplicates multi-Tank victims, keeps feedback private, and annotates the normal loss feed", () => {
    const { state, tank, victim } = scenario();
    const other = spawnEntity(state, "tank", 0, { x: tank.x, y: tank.y + 50 });
    const second = spawnEntity(state, "medic", 1, {
      x: victim.x,
      y: victim.y + 50,
    });
    for (const e of [victim, second]) e.camouflagedUntil = 1000;
    const feed = new EventFeed();
    state.explored[0].fill(1);
    feed.record(observe(state, 0));
    // Shared resolution tested directly to isolate overlapping chassis from
    // ordinary friendly-vehicle collision (which remains unchanged).
    const before = crushPositions(state);
    tank.x += 55;
    other.x += 55;
    resolveCrushing(state, before);
    resolveCrushing(state, before);
    expect(state.events.filter((e) => e.type === "crushed")).toHaveLength(2);
    expect(victim.health).toBe(0);
    expect(second.health).toBe(0);
    state.explored[0].fill(0);
    expect(
      observe(state, 0).events.filter((e) => e.type === "crushed"),
    ).toHaveLength(0);
    state.explored[0].fill(1);
    step(state);
    // Crush happened at tick zero, as did ordinary death cleanup.
    feed.record(observe(state, 0));
    expect(
      feed
        .visible(state.tick)
        .filter((l) => l.text.includes("crushed by a Tank")),
    ).toHaveLength(2);
    expect(state.players[1].lost).toBe(2);
  });

  it("continues identical commands through a snapshot and replay without retained tick-local positions", () => {
    const { state, tank, victim } = scenario();
    victim.x += 800;
    const initial = serialize(state);
    move(state, tank);
    ticks(state, 5);
    const snapshot = serialize(state);
    const continued = restore(snapshot);
    const replay = restore(initial);
    move(
      replay,
      replay.entities.find((e) => e.id === tank.id)!,
    );
    ticks(state, 25);
    ticks(continued, 25);
    ticks(replay, 30);
    expect(hashState(continued)).toBe(hashState(state));
    expect(hashState(replay)).toBe(hashState(state));
    expect(state.entities.some((e) => e.id === victim.id)).toBe(false);
  });
});
