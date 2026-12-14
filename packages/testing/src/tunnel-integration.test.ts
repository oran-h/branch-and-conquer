import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  DRONE_CENTER_DAMAGE,
  SUPPLY_DROP,
  tileCenter,
  tunnelLength,
  tunnelPoint,
} from "@bac/content";
import {
  canObserve,
  canTarget,
  createGame,
  hashState,
  observe,
  revealVision,
  serialize,
  restore,
  spawnEntity,
  spotted,
  step,
  submitCommand,
  tunnelQuote,
  vantageOwner,
} from "@bac/simulation";
import { resolveDrones } from "../../simulation/src/systems/drones";
import { splashShot } from "../../simulation/src/systems/splash";
import { resolveSupplyDrops } from "../../simulation/src/systems/supply-drops";
import { entrant, tunnelGame } from "./tunnel-fixtures";
import { advance } from "./index";

describe("tunnels composed with current surface systems", () => {
  it("builds and continues from a snapshot on the current 72 by 48 battlefield", () => {
    const s = createGame();
    expect([s.map.width, s.map.height]).toEqual([72, 48]);
    const command = {
      type: "build-tunnel" as const,
      playerId: 0 as const,
      tick: 0,
      start: { tileX: 8, tileY: 33 },
      end: { tileX: 14, tileY: 33 },
    };
    expect(tunnelQuote(s, 0, command.start, command.end)).toMatchObject({
      ok: true,
      cost: 100,
      buildTicks: 200,
    });
    expect(submitCommand(s, command).ok).toBe(true);
    advance(s, 100);
    expect(
      s.entities.find((e) => e.id === s.tunnels[0]!.entrances[0])!.construction,
    ).toBe(100);
    const copy = restore(serialize(s));
    advance(s, 100);
    advance(copy, 100);
    expect(hashState(copy)).toBe(hashState(s));
    expect(
      s.entities.find((e) => e.id === s.tunnels[0]!.entrances[0])!.construction,
    ).toBe(0);
  });

  it("does not reveal surface terrain or spot surface targets from underground", () => {
    const g = tunnelGame(),
      { unit, command } = entrant(g, 0, 0);
    expect(submitCommand(g.s, command).ok).toBe(true);
    step(g.s);
    Object.assign(unit, tunnelPoint(g.t.route, 3000));
    unit.tunnel!.progress = 3000;
    const enemy = spawnEntity(g.s, "tank", 1, { x: unit.x, y: unit.y });
    // Remove surface spotters so this measures the traveller's own vision.
    g.s.entities = [unit, enemy];
    g.s.explored[0].fill(0);
    revealVision(g.s);
    expect(g.s.explored[0].some(Boolean)).toBe(false);
    expect(spotted(g.s, 0, enemy)).toBe(false);
    expect(canObserve(g.s, 0, enemy)).toBe(false);
  });

  it("discovers a shared pair through either entrance but hides enemy travellers until an encounter", () => {
    const g = tunnelGame(),
      enemy = entrant(g, 1, 0);
    g.s.explored[0].fill(0);
    expect(observe(g.s, 0).tunnels).toHaveLength(1); // Builder knows its own pair.
    expect(observe(g.s, 1).tunnels).toHaveLength(1); // Fixture starts explored.
    g.s.explored[1].fill(0);
    expect(observe(g.s, 1).tunnels).toHaveLength(0);
    g.s.explored[1][g.start.tileY * g.s.map.width + g.start.tileX] = 1;
    expect(observe(g.s, 1).tunnels).toHaveLength(1);
    expect(
      observe(g.s, 1).entities.filter((e) => g.t.entrances.includes(e.id)),
    ).toHaveLength(2);
    expect(submitCommand(g.s, enemy.command).ok).toBe(true);
    step(g.s);
    expect(canObserve(g.s, 0, enemy.unit)).toBe(false);
    const own = entrant(g, 0, 1);
    expect(submitCommand(g.s, own.command).ok).toBe(true);
    step(g.s);
    expect(canObserve(g.s, 0, enemy.unit)).toBe(false);
    advance(g.s, 35);
    expect(canObserve(g.s, 0, enemy.unit)).toBe(true);
    const surface = spawnEntity(g.s, "grenadier", 0, {
      x: enemy.unit.x,
      y: enemy.unit.y,
    });
    expect(canTarget(surface, enemy.unit)).toBe(false);
    expect(
      submitCommand(g.s, {
        type: "attack",
        playerId: 0,
        tick: g.s.tick,
        entityIds: [surface.id],
        targetId: enemy.unit.id,
      }).ok,
    ).toBe(false);
  });

  it("requires explored endpoints and does not disclose a hidden enemy mine through a quote", () => {
    const g = tunnelGame();
    g.s.entities = g.s.entities.filter((e) => e.kind === "headquarters");
    g.s.tunnels = [];
    g.s.players[0].nextBuildTick = 0;
    const index = g.end.tileY * g.s.map.width + g.end.tileX;
    g.s.explored[0][index] = 0;
    expect(tunnelQuote(g.s, 0, g.start, g.end)).toMatchObject({
      ok: false,
      reason: "Explore that ground first.",
    });
    g.s.explored[0][index] = 1;
    const before = tunnelQuote(g.s, 0, g.start, g.end);
    g.s.mines.push({ owner: 1, ...g.end });
    expect(tunnelQuote(g.s, 0, g.start, g.end)).toEqual(before);
  });

  it("ignores underground units for drone interception and surface splash, and protects unfinished entrances", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0),
      b = entrant(g, 1, 1);
    submitCommand(g.s, a.command);
    submitCommand(g.s, b.command);
    step(g.s);
    b.unit.tunnel!.progress = a.unit.tunnel!.progress;
    Object.assign(b.unit, { x: a.unit.x, y: a.unit.y });
    const site = g.s.entities.find((e) => e.id === g.t.entrances[0])!;
    site.construction = 100;
    const grenadier = spawnEntity(g.s, "grenadier", 1, {
      x: a.unit.x + 1000,
      y: a.unit.y,
    });
    splashShot(g.s, grenadier, a.unit, {
      radius: 1000,
      reach: "body",
      primary: "included",
      percent: 100,
    });
    expect(a.unit.health).toBe(a.unit.maxHealth);
    const control = spawnEntity(g.s, "tank", 0, { x: site.x, y: site.y });
    control.order = { type: "idle" };
    g.s.drones.push({
      id: g.s.nextId++,
      owner: 1,
      headquartersId: 6,
      x: site.x,
      y: site.y,
      tileX: g.start.tileX,
      tileY: g.start.tileY,
      health: 100,
      launchTick: g.s.tick,
    });
    resolveDrones(g.s);
    expect(a.unit.weapon!.nextAttack).toBe(0);
    expect(a.unit.health).toBe(a.unit.maxHealth);
    expect(site.health).toBe(site.maxHealth);
    expect(control.health).toBe(control.maxHealth - DRONE_CENTER_DAMAGE);
    expect(g.s.events.some((e) => e.type === "drone-down")).toBe(false);
  });

  it("does not capture surface objectives and can exit underneath an aircraft", () => {
    const g = tunnelGame(),
      { unit, command } = entrant(g, 0, 0);
    submitCommand(g.s, command);
    step(g.s);
    unit.tunnel!.progress = tunnelLength(g.t.route);
    Object.assign(unit, g.t.route.at(-1)!);
    g.s.map.vantagePoints = [
      {
        id: 1,
        name: "Surface only",
        ...g.end,
        ...g.t.route.at(-1)!,
        radius: 3000,
      },
    ];
    const entities = g.s.entities;
    g.s.entities = [unit];
    expect(vantageOwner(g.s, g.s.map.vantagePoints[0]!)).toBeNull();
    g.s.tick = SUPPLY_DROP.firstLandTick;
    g.s.supplyDrop = {
      ...g.end,
      landTick: g.s.tick,
      holder: null,
      progress: 0,
    };
    resolveSupplyDrops(g.s);
    expect(g.s.supplyDrop.progress).toBe(0);
    g.s.entities = entities;
    const flyer = spawnEntity(
      g.s,
      "aircraft",
      0,
      tileCenter(g.end.tileX + 1, g.end.tileY),
    );
    flyer.order = { type: "idle" };
    step(g.s);
    expect(unit.tunnel).toBeUndefined();
    expect({ x: unit.x, y: unit.y }).toEqual({ x: flyer.x, y: flyer.y });
    expect(unit.health).toBe(DEFINITIONS.soldier.health);
  });
});
