import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  headquarters,
  isExplored,
  observe,
  restore,
  scanActive,
  scanRemaining,
  serialize,
  siegeStatus,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import {
  DRONE_RENEW_TICKS,
  DRONE_START_STOCK,
  SCAN_COST,
  SCAN_TICKS,
  tileCenter,
} from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

function onlyHeadquarters(state: GameState): void {
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
}

function scan(state: GameState, playerId: PlayerId = 0) {
  return submitCommand(state, {
    type: "scan",
    playerId,
    tick: state.tick,
    headquartersId: headquarters(state, playerId)!.id,
  });
}

function startScan(state: GameState, playerId: PlayerId = 0): void {
  expect(scan(state, playerId).ok).toBe(true);
  step(state); // the queued command is applied on the current tick
  expect(scanActive(state, playerId)).toBe(true);
}

describe("map scan: buying and validation", () => {
  it("pays exactly the cost and records an end tick five seconds later", () => {
    const state = createGame();
    onlyHeadquarters(state);
    state.players[0].credits = SCAN_COST;
    expect(scan(state).ok).toBe(true);
    expect(state.players[0].credits).toBe(SCAN_COST); // queued, not spent yet
    step(state);
    expect(state.players[0].credits).toBe(0);
    expect(state.players[0].scanUntil).toBe(SCAN_TICKS);
  });

  it.each([
    [
      "not enough credits",
      (state: GameState) => (state.players[0].credits = 0),
    ],
    [
      "queued spending",
      (state: GameState) => {
        state.players[0].credits = SCAN_COST;
        submitCommand(state, {
          type: "produce",
          playerId: 0,
          tick: state.tick,
          headquartersId: headquarters(state, 0)!.id,
          kind: "soldier",
        });
      },
    ],
  ])("refuses %s without spending anything", (_name, setup) => {
    const state = createGame();
    onlyHeadquarters(state);
    state.players[0].credits = SCAN_COST;
    setup(state);
    const credits = state.players[0].credits;
    const commands = state.commands.length;
    expect(scan(state)).toEqual({ ok: false, reason: "Not enough credits." });
    expect(state.players[0].credits).toBe(credits);
    expect(state.players[0].scanUntil ?? 0).toBe(0);
    expect(state.commands).toHaveLength(commands);
  });

  it("refuses another player's headquarters or the wrong entity", () => {
    const state = createGame();
    onlyHeadquarters(state);
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    const enemyHq = headquarters(state, 1)!.id;
    const credits = state.players[0].credits;
    for (const headquartersId of [enemyHq, soldier.id, 999]) {
      expect(
        submitCommand(state, {
          type: "scan",
          playerId: 0,
          tick: state.tick,
          headquartersId,
        }),
      ).toEqual({ ok: false, reason: "Select your headquarters." });
    }
    expect(state.players[0].credits).toBe(credits);
    expect(state.commands).toHaveLength(0);
  });

  it("refuses a second scan while one is active or already queued", () => {
    const state = createGame();
    onlyHeadquarters(state);
    state.players[0].credits = 2 * SCAN_COST;
    expect(scan(state).ok).toBe(true);
    expect(scan(state)).toEqual({
      ok: false,
      reason: "A map scan is already queued.",
    });
    step(state);
    state.players[0].credits = 2 * SCAN_COST;
    const until = state.players[0].scanUntil;
    expect(scan(state)).toEqual({
      ok: false,
      reason: "A map scan is already active.",
    });
    expect(state.players[0].credits).toBe(2 * SCAN_COST);
    expect(state.players[0].scanUntil).toBe(until);
  });

  it("refuses once the match has ended", () => {
    const state = createGame();
    state.outcome = "red";
    expect(scan(state)).toEqual({
      ok: false,
      reason: "The match has ended.",
    });
    expect(state.commands).toHaveLength(0);
  });
});

describe("map scan: observation", () => {
  it("reveals far enemies for exactly five seconds and never changes real exploration", () => {
    const state = createGame();
    onlyHeadquarters(state);
    const far = tileCenter(60, 40);
    const enemy = spawnEntity(state, "tank", 1, far);
    const realExplored = JSON.stringify(state.explored[0]);
    expect(isExplored(state, 0, 60, 40)).toBe(false);
    expect(observe(state, 0).entities.some((e) => e.id === enemy.id)).toBe(
      false,
    );

    state.players[0].credits = SCAN_COST;
    startScan(state);
    const until = state.players[0].scanUntil!;
    expect(until - SCAN_TICKS).toBeLessThan(state.tick);
    expect(JSON.stringify(state.explored[0])).toBe(realExplored);
    expect(isExplored(state, 0, 60, 40)).toBe(false);
    expect(observe(state, 0).explored[0]!.every((tile) => tile === 1)).toBe(
      true,
    );
    expect(observe(state, 0).entities.some((e) => e.id === enemy.id)).toBe(
      true,
    );

    advance(state, until - 1 - state.tick); // last active tick
    expect(state.tick).toBe(until - 1);
    expect(scanRemaining(state, 0)).toBe(1);
    expect(observe(state, 0).entities.some((e) => e.id === enemy.id)).toBe(
      true,
    );

    step(state); // the tick the scan ends
    expect(state.tick).toBe(until);
    expect(scanActive(state, 0)).toBe(false);
    expect(scanRemaining(state, 0)).toBe(0);
    expect(observe(state, 0).entities.some((e) => e.id === enemy.id)).toBe(
      false,
    );
    expect(JSON.stringify(state.explored[0])).toBe(realExplored);
  });

  it("keeps mines and the opponent's credits, research and commands hidden", () => {
    const state = createGame();
    onlyHeadquarters(state);
    state.players[0].credits = SCAN_COST;
    state.players[1].credits = 4321;
    state.players[1].upgrades["sentinel-weapons"] = 600;
    state.mines.push({ owner: 1, tileX: 60, tileY: 40 });
    submitCommand(state, {
      type: "produce",
      playerId: 1,
      tick: state.tick,
      headquartersId: headquarters(state, 1)!.id,
      kind: "soldier",
    });
    startScan(state);
    const seen = observe(state, 0);
    expect(seen.players[1]!.credits).toBe(0);
    expect(seen.players[1]!.upgrades).toEqual({});
    expect(seen.mines.some((mine) => mine.owner === 1)).toBe(false);
    expect(seen.commands.every((command) => command.playerId === 0)).toBe(true);
    // Red's own scan is hidden from blue as well.
    expect(observe(state, 1).players[0]!.credits).toBe(0);
  });

  it("does not change the computer opponent's observation", () => {
    const withScan = createGame(11);
    const without = createGame(11);
    for (const state of [withScan, without]) {
      onlyHeadquarters(state);
      state.players[0].credits = SCAN_COST;
    }
    startScan(withScan);
    step(without);
    expect(serialize(observe(withScan, 1))).toBe(
      serialize(observe(without, 1)),
    );
  });
});

describe("map scan: snapshots, replay and Artillery", () => {
  it("replays identically with a snapshot before, during and after the scan", () => {
    const scenario = () => {
      const state = createGame(73);
      state.players[0].credits = 2000;
      const soldier = state.entities.find(
        (entity) => entity.owner === 0 && entity.kind === "soldier",
      )!;
      expect(scan(state).ok).toBe(true);
      expect(
        submitCommand(state, {
          type: "attack-move",
          playerId: 0,
          tick: state.tick,
          entityIds: [soldier.id],
          destination: tileCenter(20, 14),
        }).ok,
      ).toBe(true);
      return state;
    };
    const baseline = scenario();
    const second = scenario();
    advance(baseline, 200);
    advance(second, 200);
    const expected = hashState(baseline);
    for (const checkpoint of [0, 10, SCAN_TICKS + 5]) {
      const first = scenario();
      advance(first, checkpoint);
      const restored = restore(serialize(first));
      advance(first, 200 - checkpoint);
      advance(restored, 200 - checkpoint);
      expect(hashState(first)).toBe(expected);
      expect(hashState(restored)).toBe(expected);
      expect(hashState(second)).toBe(expected);
    }
  });

  it("loads snapshots made before scans existed", () => {
    const state = createGame();
    const expected = hashState(state);
    delete state.players[0].scanUntil;
    delete state.players[1].scanUntil;
    const restored = restore(serialize(state));
    expect(restored.players.map((player) => player.scanUntil)).toEqual([0, 0]);
    expect(hashState(restored)).toBe(expected);
  });

  it("restores a legacy snapshot to the current field order and hash", () => {
    const current = createGame(2026);
    const legacy = createGame(2026);
    for (const player of legacy.players) {
      Reflect.deleteProperty(player, "drones");
      Reflect.deleteProperty(player, "nextDroneTick");
      Reflect.deleteProperty(player, "scanUntil");
    }
    const restored = restore(serialize(legacy));
    expect(restored.players.map((player) => player.drones)).toEqual([
      DRONE_START_STOCK,
      DRONE_START_STOCK,
    ]);
    expect(restored.players.map((player) => player.nextDroneTick)).toEqual([
      DRONE_RENEW_TICKS,
      DRONE_RENEW_TICKS,
    ]);
    expect(restored.players.map((player) => player.scanUntil)).toEqual([0, 0]);
    expect(Object.keys(restored.players[0])).toEqual(
      Object.keys(current.players[0]),
    );
    expect(hashState(restored)).toBe(hashState(current));
  });

  it("restores a current scan-and-drone snapshot to the same hash", () => {
    const state = exploreAll(createGame(73));
    state.players[0].credits = SCAN_COST;
    expect(scan(state).ok).toBe(true);
    step(state);
    expect(
      submitCommand(state, {
        type: "launch-drone",
        playerId: 0,
        tick: state.tick,
        headquartersId: headquarters(state, 0)!.id,
        tileX: 20,
        tileY: 14,
      }).ok,
    ).toBe(true);
    step(state);
    expect(state.drones).toHaveLength(1);
    expect(hashState(restore(serialize(state)))).toBe(hashState(state));
  });

  it("never counts as an Artillery spotter", () => {
    const state = exploreAll(createGame());
    onlyHeadquarters(state);
    const artillery = spawnEntity(state, "artillery", 0, tileCenter(8, 13));
    const tank = spawnEntity(state, "tank", 1, tileCenter(25, 13));
    state.players[0].credits = SCAN_COST;
    startScan(state);
    expect(observe(state, 0).entities.some((e) => e.id === tank.id)).toBe(true);
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [artillery.id],
        targetId: tank.id,
      }).ok,
    ).toBe(true);
    step(state); // apply the queued attack like the live game does
    expect(siegeStatus(state, artillery)).toBe("needs-spotter");
    advance(state, 50); // still inside the five-second scan
    expect(scanActive(state, 0)).toBe(true);
    expect(tank.health).toBe(tank.maxHealth);
    // A real spotter, not the scan, lets the gun fire.
    spawnEntity(state, "soldier", 0, tileCenter(21, 13));
    step(state);
    expect(tank.health).toBeLessThan(tank.maxHealth);
  });

  it("cannot order Artillery onto a target only the scan reveals", () => {
    const state = createGame();
    onlyHeadquarters(state);
    const home = tileOf(headquarters(state, 0)!);
    const artillery = spawnEntity(
      state,
      "artillery",
      0,
      tileCenter(home.tileX + 1, home.tileY),
    );
    const tank = spawnEntity(
      state,
      "tank",
      1,
      tileCenter(home.tileX + 25, home.tileY),
    );
    expect(isExplored(state, 0, home.tileX + 25, home.tileY)).toBe(false);
    state.players[0].credits = SCAN_COST;
    startScan(state);
    expect(observe(state, 0).entities.some((e) => e.id === tank.id)).toBe(true);
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [artillery.id],
        targetId: tank.id,
      }),
    ).toEqual({ ok: false, reason: "Choose an enemy target." });
  });
});
