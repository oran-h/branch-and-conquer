import { describe, expect, it } from "vitest";
import {
  camouflageAvailable,
  createGame,
  hashState,
  isCamouflaged,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  CAMOUFLAGE_GATHER_TICKS,
  CAMOUFLAGE_STOCK_LIMIT,
  CAMOUFLAGE_TICKS,
  DRONE_HEALTH,
  TERRAIN_FOREST,
  tileCenter,
  findBridgeSpans,
} from "@bac/content";
import type { Entity, GameState, PlayerId, UnitKind } from "@bac/shared";
import { applyDamage } from "../../simulation/src/entities";
import { loadSavedGame, saveGame } from "../../../apps/web/src/saved-game";
import { entrant, tunnelGame } from "./tunnel-fixtures";

/**
 * Open ground with only the two headquarters, no deposits, and one 2×2
 * forest at tiles (20..21, 10..11). Tile (22, 10) is beside it.
 */
function forestField(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const { width } = state.map;
  state.map = {
    ...state.map,
    terrain: state.map.terrain.map(() => 0),
    deposits: [],
  };
  for (const [x, y] of [
    [20, 10],
    [21, 10],
    [20, 11],
    [21, 11],
  ] as const)
    state.map.terrain[y * width + x] = TERRAIN_FOREST;
  // The staged terrain decides which bridges exist (#594).
  state.bridges = findBridgeSpans(state.map);
  return state;
}

function unit(
  state: GameState,
  kind: UnitKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(x, y));
  entity.order = { type: "idle" };
  return entity;
}

function advance(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(state);
}

function camouflage(state: GameState, owner: PlayerId, units: Entity[]) {
  return submitCommand(state, {
    type: "camouflage",
    playerId: owner,
    tick: state.tick,
    entityIds: units.map((u) => u.id),
  });
}

const sees = (state: GameState, player: PlayerId, entity: Entity) =>
  observe(state, player).entities.some((e) => e.id === entity.id);

describe("camouflage (#321)", () => {
  describe("gathering", () => {
    it("earns one for an idle Sentinel beside a forest every 200 ticks, for both sides", () => {
      for (const owner of [0, 1] as const) {
        const state = forestField();
        unit(state, "soldier", owner, 22, 10);
        advance(state, CAMOUFLAGE_GATHER_TICKS - 1);
        expect(state.players[owner].camouflage).toBe(0);
        advance(state, 1);
        expect(state.players[owner].camouflage).toBe(1);
        expect(state.players[owner === 0 ? 1 : 0].camouflage).toBe(0);
      }
    });

    it("counts diagonal neighbours, Shielded Sentinels, and several gatherers at once", () => {
      const state = forestField();
      unit(state, "soldier", 0, 22, 12); // diagonal to (21, 11)
      unit(state, "shielded-sentinel", 0, 19, 10);
      advance(state, CAMOUFLAGE_GATHER_TICKS);
      expect(state.players[0].camouflage).toBe(2);
    });

    it("stops at the stock limit", () => {
      const state = forestField();
      unit(state, "soldier", 0, 22, 10);
      state.players[0].camouflage = CAMOUFLAGE_STOCK_LIMIT - 1;
      advance(state, 3 * CAMOUFLAGE_GATHER_TICKS);
      expect(state.players[0].camouflage).toBe(CAMOUFLAGE_STOCK_LIMIT);
    });

    it("needs a still Sentinel right beside the forest", () => {
      const state = forestField();
      unit(state, "soldier", 0, 23, 10); // two tiles away
      unit(state, "harvester", 0, 22, 11);
      unit(state, "tank", 0, 19, 11);
      // Walking past the forest edge, back and forth, never gathers.
      const walker = unit(state, "soldier", 0, 22, 9);
      for (let t = 0; t < 2 * CAMOUFLAGE_GATHER_TICKS; t++) {
        if (t % 40 === 0)
          walker.order = {
            type: "move",
            destination: tileCenter(22, t % 80 === 0 ? 12 : 9),
          };
        step(state);
      }
      expect(state.players[0].camouflage).toBe(0);
    });

    it("starts over when the Sentinel moves away", () => {
      const state = forestField();
      const sentinel = unit(state, "soldier", 0, 22, 10);
      advance(state, CAMOUFLAGE_GATHER_TICKS - 10);
      sentinel.order = { type: "move", destination: tileCenter(22, 9) };
      step(state);
      expect(sentinel.camouflageProgress).toBe(0);
    });
  });

  describe("using it", () => {
    it("is refused without camouflage, without Sentinels, or once all are hidden", () => {
      const state = forestField();
      const sentinel = unit(state, "soldier", 0, 30, 20);
      const tank = unit(state, "tank", 0, 31, 20);
      const enemy = unit(state, "soldier", 1, 50, 20);
      expect(camouflage(state, 0, [sentinel])).toEqual({
        ok: false,
        reason: "No camouflage.",
      });
      state.players[0].camouflage = 2;
      for (const units of [[tank], [enemy], []])
        expect(camouflage(state, 0, units)).toEqual({
          ok: false,
          reason: "Select Sentinels.",
        });
      expect(camouflage(state, 0, [sentinel, tank])).toEqual({ ok: true });
      step(state);
      expect(camouflage(state, 0, [sentinel])).toEqual({
        ok: false,
        reason: "Already camouflaged.",
      });
      expect(
        validateCommand(state, {
          type: "camouflage",
          playerId: 0,
          tick: state.tick,
          entityIds: "all",
        }),
      ).toEqual({ ok: false, reason: "Select Sentinels." });
    });

    it("cannot spend the same camouflage twice in one tick", () => {
      const state = forestField();
      const a = unit(state, "soldier", 0, 30, 20);
      const b = unit(state, "soldier", 0, 30, 22);
      state.players[0].camouflage = 1;
      expect(camouflage(state, 0, [a])).toEqual({ ok: true });
      expect(camouflageAvailable(state, 0)).toBe(0);
      expect(camouflage(state, 0, [b])).toEqual({
        ok: false,
        reason: "No camouflage.",
      });
    });

    it("spends one and hides the first three selected Sentinels for exactly 100 ticks", () => {
      const state = forestField();
      const sentinels = [30, 31, 32, 33].map((x) =>
        unit(state, "soldier", 0, x, 20),
      );
      state.players[0].camouflage = 2;
      camouflage(state, 0, [...sentinels].reverse());
      step(state);
      const start = state.tick - 1;
      expect(state.players[0].camouflage).toBe(1);
      expect(sentinels.map((s) => isCamouflaged(state, s))).toEqual([
        true,
        true,
        true,
        false,
      ]);
      while (state.tick < start + CAMOUFLAGE_TICKS) {
        expect(isCamouflaged(state, sentinels[0]!)).toBe(true);
        step(state);
      }
      expect(isCamouflaged(state, sentinels[0]!)).toBe(false);
    });
  });

  describe("hidden from the enemy", () => {
    /** Blue Sentinel walking south past a Red Sentinel and Turret 2.5 tiles away. */
    function sneak() {
      const state = forestField();
      const blue = unit(state, "soldier", 0, 30, 14);
      const red = unit(state, "soldier", 1, 33, 18);
      const turret = spawnEntity(state, "turret", 1, tileCenter(27, 18));
      advance(state, 2);
      expect(sees(state, 1, blue)).toBe(true);
      state.players[0].camouflage = 1;
      camouflage(state, 0, [blue]);
      blue.order = { type: "move", destination: tileCenter(30, 21) };
      step(state);
      return { state, blue, red, turret };
    }

    it("is left out of the enemy's observation, not its owner's", () => {
      const { state, blue } = sneak();
      expect(isCamouflaged(state, blue)).toBe(true);
      expect(sees(state, 1, blue)).toBe(false);
      expect(sees(state, 0, blue)).toBe(true);
    });

    it("is never shot at by enemy units or towers while hidden", () => {
      const { state, blue } = sneak();
      for (let t = 0; t < CAMOUFLAGE_TICKS - 5; t++) {
        step(state);
        expect(blue.health, `tick ${t}`).toBe(blue.maxHealth);
      }
    });

    it("refuses attack orders on it and drops one already under way", () => {
      const { state, blue, red } = sneak();
      const attack = {
        type: "attack" as const,
        playerId: 1 as const,
        tick: state.tick,
        entityIds: [red.id],
        targetId: blue.id,
      };
      expect(validateCommand(state, attack)).toEqual({
        ok: false,
        reason: "Choose an enemy target.",
      });
      red.order = { type: "attack", targetId: blue.id };
      step(state);
      expect(red.order.type).toBe("idle");
    });

    it("is invisible to the computer opponent", () => {
      const { state, blue } = sneak();
      const ai = new SkirmishOpponent();
      for (let t = 0; t < CAMOUFLAGE_TICKS - 5; t++) {
        for (const command of ai.commands(state, 1)) {
          expect(JSON.stringify(command)).not.toContain(
            `"targetId":${blue.id}`,
          );
          submitCommand(state, command);
        }
        step(state);
      }
      expect(blue.health).toBe(blue.maxHealth);
    });

    it("can be seen and targeted again once it wears off", () => {
      const { state, blue, red } = sneak();
      blue.order = { type: "idle" };
      advance(state, CAMOUFLAGE_TICKS);
      expect(isCamouflaged(state, blue)).toBe(false);
      expect(sees(state, 1, blue)).toBe(true);
      expect(
        validateCommand(state, {
          type: "attack",
          playerId: 1,
          tick: state.tick,
          entityIds: [red.id],
          targetId: blue.id,
        }),
      ).toEqual({ ok: true });
    });

    it("keeps a heal from an older snapshot, with no healed id, hidden at the unit's position", () => {
      // Heals now name the unit healed (see camouflage-boundaries.test.ts for
      // a real heal and a move); one from before that is matched by position.
      const { state, blue } = sneak();
      state.events.push({
        type: "heal",
        tick: state.tick,
        entityId: 999,
        owner: 0,
        from: { x: blue.x - 2000, y: blue.y },
        to: { x: blue.x, y: blue.y },
      });
      expect(observe(state, 1).events.some((e) => e.type === "heal")).toBe(
        false,
      );
      expect(observe(state, 0).events.some((e) => e.type === "heal")).toBe(
        true,
      );
    });
  });

  describe("revealed early", () => {
    it("by firing", () => {
      const state = forestField();
      const blue = unit(state, "soldier", 0, 30, 14);
      state.players[0].camouflage = 1;
      camouflage(state, 0, [blue]);
      step(state);
      expect(isCamouflaged(state, blue)).toBe(true);
      // An enemy walks into range (but not within a tile): the idle
      // Sentinel opens fire and gives itself away.
      const red = unit(state, "soldier", 1, 33, 14);
      advance(state, 3);
      expect(red.health).toBeLessThan(red.maxHealth);
      expect(isCamouflaged(state, blue)).toBe(false);
      expect(sees(state, 1, blue)).toBe(true);
    });

    it("by firing at a strike drone", () => {
      const state = forestField();
      const blue = unit(state, "soldier", 0, 30, 14);
      state.players[0].camouflage = 1;
      camouflage(state, 0, [blue]);
      step(state);
      expect(isCamouflaged(state, blue)).toBe(true);
      // A drone is not a unit, so only the shot can give the Sentinel away.
      const drone = {
        id: state.nextId++,
        owner: 1 as const,
        headquartersId: state.entities.find(
          (e) => e.kind === "headquarters" && e.owner === 1,
        )!.id,
        x: blue.x + 2000,
        y: blue.y,
        tileX: 8,
        tileY: 37,
        health: DRONE_HEALTH,
        launchTick: state.tick,
      };
      state.drones.push(drone);
      step(state);
      expect(drone.health).toBeLessThan(DRONE_HEALTH);
      expect(isCamouflaged(state, blue)).toBe(false);
    });

    it("by firing inside a tunnel", () => {
      const g = tunnelGame(),
        blue = entrant(g, 0, 0),
        red = entrant(g, 1, 1);
      // Red holds fire, so Blue is never hit and only its own shot reveals it.
      red.unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
      expect(submitCommand(g.s, blue.command).ok).toBe(true);
      expect(submitCommand(g.s, red.command).ok).toBe(true);
      blue.unit.camouflagedUntil = g.s.tick + 10_000;
      let fired = false;
      for (let t = 0; t < 200 && !fired; t++) {
        step(g.s);
        fired = red.unit.health < red.unit.maxHealth;
        if (!fired) expect(isCamouflaged(g.s, blue.unit)).toBe(true);
      }
      expect(fired).toBe(true);
      expect(blue.unit.tunnel).toBeDefined();
      expect(blue.unit.health).toBe(blue.unit.maxHealth);
      expect(isCamouflaged(g.s, blue.unit)).toBe(false);
    });

    it("by taking damage", () => {
      const state = forestField();
      const blue = unit(state, "soldier", 0, 30, 14);
      state.players[0].camouflage = 1;
      camouflage(state, 0, [blue]);
      step(state);
      applyDamage(blue, 5);
      expect(isCamouflaged(state, blue)).toBe(false);
    });

    it("by an enemy unit within one tile", () => {
      const state = forestField();
      // Walking units hold fire, so only proximity can reveal it here.
      const blue = unit(state, "soldier", 0, 30, 10);
      blue.order = { type: "move", destination: tileCenter(32, 20) };
      state.players[0].camouflage = 1;
      camouflage(state, 0, [blue]);
      step(state);
      // An unarmed Red Harvester stands just beside its route.
      const red = unit(state, "harvester", 1, 32, 15);
      let revealed = false;
      for (let t = 0; t < 60 && !revealed; t++) {
        const near = Math.hypot(red.x - blue.x, red.y - blue.y) <= 1000;
        step(state);
        expect(blue.order.type).toBe("move");
        revealed = !isCamouflaged(state, blue);
        // Never revealed while still more than a tile away.
        if (revealed)
          expect(
            near || Math.hypot(red.x - blue.x, red.y - blue.y) <= 1000,
          ).toBe(true);
      }
      expect(revealed).toBe(true);
      expect(blue.health).toBe(blue.maxHealth);
      expect(red.health).toBe(red.maxHealth);
    });
  });

  describe("snapshots and replays", () => {
    it("continues identically from snapshots taken while gathering and while hidden", () => {
      const state = forestField();
      unit(state, "soldier", 0, 22, 10);
      const runner = unit(state, "soldier", 0, 30, 14);
      unit(state, "soldier", 1, 33, 22);
      advance(state, CAMOUFLAGE_GATHER_TICKS / 2);
      const gathering = restore(serialize(state));
      advance(state, CAMOUFLAGE_GATHER_TICKS);
      advance(gathering, CAMOUFLAGE_GATHER_TICKS);
      expect(hashState(gathering)).toBe(hashState(state));
      camouflage(state, 0, [runner]);
      runner.order = { type: "move", destination: tileCenter(30, 24) };
      advance(state, 20);
      expect(isCamouflaged(state, runner)).toBe(true);
      const hidden = restore(serialize(state));
      advance(state, 200);
      advance(hidden, 200);
      expect(hashState(hidden)).toBe(hashState(state));
    });

    it("loads snapshots from before camouflage, and refuses corrupt values", () => {
      const state = forestField();
      unit(state, "soldier", 0, 22, 10);
      advance(state, 20);
      const legacy = JSON.parse(serialize(state));
      for (const player of legacy.players) delete player.camouflage;
      for (const entity of legacy.entities) {
        delete entity.camouflagedUntil;
        delete entity.camouflageProgress;
      }
      const restored = restore(JSON.stringify(legacy));
      expect(restored.players.map((p) => p.camouflage)).toEqual([0, 0]);
      expect(restored.entities.every((e) => e.camouflagedUntil === 0)).toBe(
        true,
      );
      const again = restore(JSON.stringify(legacy));
      advance(restored, CAMOUFLAGE_GATHER_TICKS);
      advance(again, CAMOUFLAGE_GATHER_TICKS);
      expect(restored.players[0].camouflage).toBe(1);
      expect(hashState(again)).toBe(hashState(restored));

      for (const corrupt of [
        (s: GameState) =>
          (s.players[0].camouflage = CAMOUFLAGE_STOCK_LIMIT + 1),
        (s: GameState) => (s.entities[0]!.camouflagedUntil = -1),
        (s: GameState) => (s.entities[0]!.camouflageProgress = 0.5),
      ]) {
        const copy = JSON.parse(serialize(state));
        corrupt(copy);
        expect(() => restore(JSON.stringify(copy))).toThrow();
      }
    });

    it("survives a saved game, with a hidden Sentinel and a camouflage order still pending", () => {
      const state = createGame();
      const [first, second] = state.entities.filter(
        (e) => e.owner === 0 && e.kind === "soldier",
      );
      state.players[0].camouflage = 2;
      camouflage(state, 0, [first!]);
      step(state);
      expect(isCamouflaged(state, first!)).toBe(true);
      // An order scheduled ahead is saved with the game, not yet applied.
      expect(
        submitCommand(state, {
          type: "camouflage",
          playerId: 0,
          tick: state.tick + 50,
          entityIds: [second!.id],
        }).ok,
      ).toBe(true);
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
      if (!loaded.ok) throw new Error(loaded.reason);
      expect(hashState(loaded.state)).toBe(hashState(state));
      advance(state, 60);
      advance(loaded.state, 60);
      expect(hashState(loaded.state)).toBe(hashState(state));
      expect(
        isCamouflaged(
          loaded.state,
          loaded.state.entities.find((e) => e.id === second!.id)!,
        ),
      ).toBe(true);
    });

    it("replays identically", () => {
      const run = () => {
        const state = forestField();
        unit(state, "soldier", 0, 22, 10);
        const runner = unit(state, "soldier", 0, 30, 14);
        unit(state, "soldier", 1, 33, 18);
        advance(state, CAMOUFLAGE_GATHER_TICKS);
        camouflage(state, 0, [runner]);
        advance(state, 300);
        return state;
      };
      expect(hashState(run())).toBe(hashState(run()));
    });
  });
});
