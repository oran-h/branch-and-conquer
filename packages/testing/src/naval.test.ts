import { saveGame, loadSavedGame } from "../../../apps/web/src/saved-game";
import { describe, expect, it } from "vitest";
import { NavalOpponent } from "@bac/computer-ai";
import { DEFINITIONS, NAVAL_BATTLEFIELD, tileCenter } from "@bac/content";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import {
  createGame,
  findPath,
  hashState,
  headquarters,
  restore,
  serialize,
  siteCheck,
  step,
  submitCommand,
} from "@bac/simulation";
import { applyCommand } from "../../simulation/src/commands/apply-command";

function play(
  state: GameState,
  ticks: number,
  owners: readonly PlayerId[] = [],
): void {
  const ai = new NavalOpponent();
  for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
    for (const owner of owners)
      for (const command of ai.commands(state, owner))
        expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
  }
}

const sites = [
  [
    [18, 20],
    [18, 28],
  ],
  [
    [53, 27],
    [53, 19],
  ],
] as const;

describe("Naval Warfare", () => {
  it("pairs the separate mode with its symmetric island map and coastal economy", () => {
    const state = createGame(2026, undefined, "naval");
    expect(state.mode).toBe("naval");
    expect(state.map.id).toBe(NAVAL_BATTLEFIELD);
    expect(state.map.terrain).toEqual([...state.map.terrain].reverse());
    for (const owner of [0, 1] as const) {
      const hq = headquarters(state, owner)!;
      const harvester = state.entities.find(
        (entity) => entity.owner === owner && entity.kind === "harvester",
      )!;
      for (const deposit of state.map.deposits.filter(
        (source) => Math.abs(source.x - hq.x) < 15 * TILE,
      ))
        expect(findPath(state, harvester, deposit).at(-1)).toEqual({
          x: deposit.x,
          y: deposit.y,
        });
      expect(
        findPath(state, harvester, headquarters(state, owner === 0 ? 1 : 0)!),
      ).toEqual([]);
      for (const [tileX, tileY] of sites[owner])
        expect(siteCheck(state, owner, "port", tileX, tileY)).toEqual({
          ok: true,
        });
      const source = owner === 0 ? tileCenter(19, 24) : tileCenter(52, 23);
      const target = owner === 0 ? tileCenter(52, 23) : tileCenter(19, 24);
      expect(
        findPath(state, source, target, new Set(), "water").at(-1),
      ).toEqual(target);
    }
    expect(() => createGame(1, "verdant-divide", "naval")).toThrow();
    expect(() => createGame(1, NAVAL_BATTLEFIELD)).toThrow();
    expect(createGame().mode).toBeUndefined();
  });

  it.each([0, 1] as const)(
    "enforces player %i's roster at validation and execution without spending",
    (owner) => {
      const state = createGame(1, undefined, "naval");
      const hq = headquarters(state, owner)!;
      const original = serialize(state);
      const command = {
        type: "produce",
        playerId: owner,
        tick: 0,
        headquartersId: hq.id,
        kind: "tank",
      } as const;
      expect(submitCommand(state, command).ok).toBe(false);
      applyCommand(state, command);
      expect(serialize(state)).toBe(original);
      expect(
        submitCommand(state, {
          type: "build",
          playerId: owner,
          tick: 0,
          buildingKind: "turret",
          tileX: 10,
          tileY: 20,
        }).ok,
      ).toBe(false);
      expect(
        submitCommand(state, {
          type: "build-tunnel",
          playerId: owner,
          tick: 0,
          start: { tileX: 10, tileY: 20 },
          end: { tileX: 14, tileY: 20 },
        }).ok,
      ).toBe(false);
      expect(submitCommand(state, { ...command, kind: "harvester" })).toEqual({
        ok: true,
      });
      // A pending Harvester reserves enough credits to prevent a simultaneous Port.
      const [tileX, tileY] = sites[owner][0];
      expect(
        submitCommand(state, {
          type: "build",
          playerId: owner,
          tick: 0,
          buildingKind: "port",
          tileX,
          tileY,
        }).ok,
      ).toBe(false);
      play(state, DEFINITIONS.harvester.buildTicks + 1);
      expect(state.players[owner].produced).toBe(1);
      expect(hq.queue).toEqual([]);
    },
  );

  it.each([0, 1] as const)(
    "rebuilds player %i's first Port through normal income and keeps ship production available",
    (owner) => {
      const state = createGame(1, undefined, "naval");
      const [tileX, tileY] = sites[owner][0];
      expect(
        submitCommand(state, {
          type: "build",
          playerId: owner,
          tick: 0,
          buildingKind: "port",
          tileX,
          tileY,
        }),
      ).toEqual({ ok: true });
      play(state, 1000);
      const port = state.entities.find(
        (entity) => entity.owner === owner && entity.kind === "port",
      )!;
      expect(port.construction).toBe(0);
      expect(state.players[owner].gathered).toBeGreaterThan(0);
      expect(
        submitCommand(state, {
          type: "produce",
          playerId: owner,
          tick: state.tick,
          headquartersId: port.id,
          kind: "gunboat",
        }),
      ).toEqual({ ok: true });
      play(state, DEFINITIONS.gunboat.buildTicks + 1);
      expect(
        state.entities.some(
          (entity) => entity.owner === owner && entity.kind === "gunboat",
        ),
      ).toBe(true);
      port.health = 0;
      play(state, 1);
      const [nextX, nextY] = sites[owner][1];
      expect(
        submitCommand(state, {
          type: "build",
          playerId: owner,
          tick: state.tick,
          buildingKind: "port",
          tileX: nextX,
          tileY: nextY,
        }),
      ).toEqual({ ok: true });
      play(state, DEFINITIONS.port.buildTicks + 1);
      const replacement = state.entities.find(
        (entity) => entity.owner === owner && entity.kind === "port",
      )!;
      expect(replacement.id).not.toBe(port.id);
      expect(replacement.construction).toBe(0);
    },
  );

  it.each(["normal", "hard"] as const)(
    "finishes a legal %s naval assault for either side",
    (difficulty) => {
      for (const owner of [0, 1] as const) {
        const state = createGame(2026, undefined, "naval", difficulty);
        play(state, 6000, [owner]);
        expect(state.outcome).toBe(owner === 0 ? "blue" : "red");
        expect(state.players[owner].produced).toBeGreaterThanOrEqual(4);
        expect(state.supplyDrop).toBeNull();
      }
    },
  );

  it("continues deterministically through construction, ship queues, combat and depleted home sources", () => {
    const state = createGame(2, undefined, "naval", "hard");
    for (const ticks of [200, 500, 800, 1200]) {
      play(state, ticks, [0, 1]);
      const copy = restore(serialize(state));
      expect(copy.mode).toBe("naval");
      play(state, 100, [0, 1]);
      play(copy, 100, [0, 1]);
      expect(hashState(copy)).toBe(hashState(state));
    }
    for (const deposit of state.map.deposits) deposit.amount = 0;
    play(state, 3000, [0, 1]);
    expect(restore(serialize(state)).supplyDrop).toBeNull();
  });

  it("makes the same decisions when only hidden enemy state changes", () => {
    const state = createGame(3, undefined, "naval");
    play(state, 1200, [1]);
    const copy = restore(serialize(state));
    const enemy = headquarters(copy, 0)!;
    enemy.health = 1;
    enemy.x = 1000;
    copy.players[0].credits = 99999;
    copy.entities = copy.entities.filter(
      (entity) => entity.owner !== 0 || entity.kind === "headquarters",
    );
    const ai = new NavalOpponent();
    expect(ai.commands(copy, 1)).toEqual(ai.commands(state, 1));
  });

  it("replaces an AI Port after its first loss", () => {
    const state = createGame(1, undefined, "naval");
    play(state, 900, [1]);
    const first = state.entities.find((entity) => entity.kind === "port")!;
    expect(first).toBeDefined();
    first.health = 0;
    play(state, 800, [1]);
    expect(
      state.entities.some(
        (entity) =>
          entity.kind === "port" &&
          entity.id !== first.id &&
          entity.construction === 0,
      ),
    ).toBe(true);
  });

  it("continues accepted island mines through the local naval save slot", () => {
    const state = createGame(2026, undefined, "naval");
    for (const playerId of [0, 1] as const) {
      const sentinel = state.entities.find(
        (e) => e.owner === playerId && e.kind === "soldier",
      )!;
      expect(
        submitCommand(state, {
          type: "place-mine",
          playerId,
          tick: state.tick,
          sentinelId: sentinel.id,
        }).ok,
      ).toBe(true);
    }
    play(state, 1);
    expect(state.mines).toHaveLength(2);
    let saved: string | null = null;
    const store = {
      getItem: () => saved,
      setItem: (_key: string, value: string) => {
        saved = value;
      },
      removeItem: () => {
        saved = null;
      },
    };
    expect(saveGame(state, store, 1)).toBe(true);
    const loaded = loadSavedGame(store);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(hashState(loaded.state)).toBe(hashState(state));
    play(state, 100);
    play(loaded.state, 100);
    expect(hashState(loaded.state)).toBe(hashState(state));
  });

  it("rejects inconsistent naval snapshots while preserving legacy mode defaults", () => {
    const state = createGame(1, undefined, "naval");
    const save = () => JSON.parse(serialize(state)) as GameState;
    const wrongMap = save();
    wrongMap.map.id = "copper-spring";
    expect(() => restore(serialize(wrongMap))).toThrow();
    const missingMode = save();
    delete missingMode.mode;
    expect(() => restore(serialize(missingMode))).toThrow();
    const wrongRoster = save();
    wrongRoster.entities.find((entity) => entity.kind === "soldier")!.kind =
      "tank";
    expect(() => restore(serialize(wrongRoster))).toThrow();
    const wrongQueue = save();
    wrongQueue.entities[0]!.queue.push({
      id: wrongQueue.nextProductionId++,
      kind: "gunboat",
      total: 300,
      remaining: 300,
      price: DEFINITIONS.gunboat.cost,
    });
    expect(() => restore(serialize(wrongQueue))).toThrow();
    const wrongSurvival = save();
    wrongSurvival.survival = { credited: [], units: [] };
    expect(() => restore(serialize(wrongSurvival))).toThrow();
    const legacy = createGame();
    expect(restore(serialize(legacy)).mode).toBeUndefined();
  });
});
