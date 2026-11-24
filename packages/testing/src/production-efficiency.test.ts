import { describe, expect, it } from "vitest";
import { DEFINITIONS, UPGRADES, tileCenter } from "@bac/content";
import type { GameState, PlayerId, UnitKind } from "@bac/shared";
import {
  createGame,
  headquarters,
  productionDuration,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

const UPGRADE = "production-efficiency";
const RESEARCH_TICKS = UPGRADES[UPGRADE].researchTicks;

function scenario(owner: PlayerId = 0) {
  const state = createGame();
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  state.map.elevation?.fill(0);
  state.map.vantagePoints = [];
  state.players[owner].credits = 10000;
  return { state, owner, hq: headquarters(state, owner)! };
}

function research(state: GameState, owner: PlayerId) {
  return submitCommand(state, {
    type: "research",
    playerId: owner,
    tick: state.tick,
    headquartersId: headquarters(state, owner)!.id,
    upgrade: UPGRADE,
  });
}

function produce(
  state: GameState,
  owner: PlayerId,
  kind: UnitKind = "soldier",
) {
  expect(
    submitCommand(state, {
      type: "produce",
      playerId: owner,
      tick: state.tick,
      headquartersId: headquarters(state, owner)!.id,
      kind,
    }).ok,
  ).toBe(true);
}

function advance(state: GameState, ticks: number) {
  for (let tick = 0; tick < ticks; tick++) step(state);
}

describe("headquarters Production Efficiency", () => {
  it.each([0, 1] as const)(
    "charges 300 and researches for 30 seconds for owner %s",
    (owner) => {
      const { state } = scenario(owner);
      expect(research(state, owner).ok).toBe(true);
      step(state);
      expect(state.players[owner].credits).toBe(9700);
      expect(state.players[owner].upgrades[UPGRADE]).toBe(RESEARCH_TICKS);
      expect(research(state, owner)).toMatchObject({ ok: false });
    },
  );

  it.each([0, 1] as const)(
    "shortens new jobs for owner %s without changing the purchase charge",
    (owner) => {
      const { state, hq } = scenario(owner);
      state.tick = RESEARCH_TICKS;
      state.players[owner].upgrades[UPGRADE] = RESEARCH_TICKS;
      produce(state, owner);
      step(state);
      expect(hq.queue[0]).toMatchObject({ total: 80, remaining: 79 });
      expect(state.players[owner].credits).toBe(
        10000 - DEFINITIONS.soldier.cost,
      );
      advance(state, 79);
      expect(hq.queue).toEqual([]);
      expect(state.players[owner].produced).toBe(1);
    },
  );

  it("applies completed research to jobs started by repeat production", () => {
    const { state, hq } = scenario();
    state.tick = RESEARCH_TICKS;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    expect(
      submitCommand(state, {
        type: "set-repeat",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind: "soldier",
      }).ok,
    ).toBe(true);
    step(state);
    expect(hq.queue[0]).toMatchObject({
      started: true,
      total: 80,
      remaining: 79,
    });
    expect(state.players[0].credits).toBe(10000 - DEFINITIONS.soldier.cost);
  });

  it.each([-1, 0, 1])(
    "fixes duration at job start relative to completion tick %i",
    (offset) => {
      const { state, hq } = scenario();
      state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
      state.tick = RESEARCH_TICKS + offset;
      produce(state, 0);
      step(state);
      expect(hq.queue[0]!.total).toBe(offset < 0 ? 100 : 80);
      step(state);
      expect(hq.queue[0]!.total).toBe(offset < 0 ? 100 : 80);
    },
  );

  it("upgrades a waiting item bought before completion while retaining the running job", () => {
    const { state, hq } = scenario();
    state.tick = RESEARCH_TICKS - 2;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    produce(state, 0);
    produce(state, 0, "tank");
    step(state);
    expect(hq.queue.map((item) => item.total)).toEqual([100, 300]);
    advance(state, 99);
    expect(hq.queue).toHaveLength(1);
    step(state);
    expect(hq.queue[0]).toMatchObject({
      kind: "tank",
      total: 240,
      remaining: 239,
    });
  });

  it("starts a waiting job at the shorter duration after canceling the active job", () => {
    const { state, hq } = scenario();
    state.tick = RESEARCH_TICKS - 1;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    produce(state, 0);
    produce(state, 0, "tank");
    step(state);
    const credits = state.players[0].credits;
    expect(
      submitCommand(state, {
        type: "cancel",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        productionId: hq.queue[0]!.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(state.players[0].credits - credits).toBe(
      Math.floor((DEFINITIONS.soldier.cost * 99) / 100),
    );
    expect(hq.queue[0]).toMatchObject({
      kind: "tank",
      total: 240,
      remaining: 239,
    });
  });

  it("refunds the unbuilt fraction of the paid price after shortening production", () => {
    const { state, hq } = scenario();
    state.tick = RESEARCH_TICKS;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    produce(state, 0, "tank");
    advance(state, 120);
    expect(hq.queue[0]).toMatchObject({ total: 240, remaining: 120 });
    const credits = state.players[0].credits;
    expect(
      submitCommand(state, {
        type: "cancel",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        productionId: hq.queue[0]!.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(state.players[0].credits - credits).toBe(DEFINITIONS.tank.cost / 2);
  });

  it("keeps a finished job blocked at the exit ready across research completion", () => {
    const { state, hq } = scenario();
    state.tick = RESEARCH_TICKS - 1;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    state.map.terrain.fill(1);
    hq.queue.push({
      id: state.nextProductionId++,
      kind: "soldier",
      total: 100,
      remaining: 0,
      price: DEFINITIONS.soldier.cost,
      started: true,
    });
    advance(state, 3);
    expect(hq.queue[0]).toMatchObject({ total: 100, remaining: 0 });
    expect(state.players[0].produced).toBe(0);
  });

  it("keeps ship production at a Port at its base duration", () => {
    const { state } = scenario();
    state.tick = RESEARCH_TICKS;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    const port = spawnEntity(state, "port", 0, tileCenter(20, 20));
    port.queue.push({
      id: state.nextProductionId++,
      kind: "gunboat",
      total: DEFINITIONS.gunboat.buildTicks,
      remaining: DEFINITIONS.gunboat.buildTicks,
      price: DEFINITIONS.gunboat.cost,
      started: false,
    });
    step(state);
    expect(port.queue[0]).toMatchObject({
      total: DEFINITIONS.gunboat.buildTicks,
      remaining: DEFINITIONS.gunboat.buildTicks - 1,
    });
  });

  it.each([false, true])(
    "continues identically after save/restore with completion %s",
    (completed) => {
      const { state } = scenario();
      expect(research(state, 0).ok).toBe(true);
      produce(state, 0, "artillery");
      produce(state, 0, "tank");
      advance(state, completed ? RESEARCH_TICKS + 10 : RESEARCH_TICKS - 10);
      const resumed = restore(serialize(state));
      for (let tick = 0; tick < 400; tick++) {
        step(state);
        step(resumed);
        expect(serialize(resumed)).toBe(serialize(state));
      }
    },
  );

  it("preserves legacy running-job timing and defaults to an unresearched upgrade", () => {
    const { state, hq } = scenario();
    produce(state, 0, "tank");
    advance(state, 30);
    const legacy = JSON.parse(serialize(state));
    for (const entity of legacy.entities)
      for (const item of entity.queue) delete item.started;
    const resumed = restore(JSON.stringify(legacy));
    const savedJob = headquarters(resumed, 0)!.queue[0]!;
    expect(savedJob.total).toBe(hq.queue[0]!.total);
    expect(resumed.players[0].upgrades[UPGRADE]).toBeUndefined();
    step(resumed);
    expect(savedJob).toMatchObject({ total: 300, remaining: 269 });
  });

  it("reserves the research cost against production spending on the same tick", () => {
    const { state, hq } = scenario();
    state.players[0].credits = 300;
    expect(research(state, 0).ok).toBe(true);
    expect(research(state, 0).ok).toBe(false);
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind: "soldier",
      }).ok,
    ).toBe(false);
    step(state);
    expect(state.players[0].credits).toBe(0);
  });

  it("rejects an enemy headquarters and insufficient credits", () => {
    const { state } = scenario();
    expect(
      submitCommand(state, {
        type: "research",
        playerId: 0,
        tick: state.tick,
        headquartersId: headquarters(state, 1)!.id,
        upgrade: UPGRADE,
      }).ok,
    ).toBe(false);
    state.players[0].credits = 299;
    expect(research(state, 0).ok).toBe(false);
  });

  it.each([449, 450])(
    "shares pending-spend checks with Sentinel Weapons at %i credits",
    (credits) => {
      const { state, hq } = scenario();
      state.players[0].credits = credits;
      expect(
        submitCommand(state, {
          type: "research",
          playerId: 0,
          tick: state.tick,
          headquartersId: hq.id,
          upgrade: "sentinel-weapons",
        }).ok,
      ).toBe(true);
      expect(research(state, 0).ok).toBe(credits === 450);
      step(state);
      expect(state.players[0].credits).toBe(credits === 450 ? 0 : 299);
    },
  );

  it("retains a legacy running job and upgrades a legacy waiting job on start", () => {
    const { state, hq } = scenario();
    state.tick = RESEARCH_TICKS;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    hq.queue.push(
      {
        id: state.nextProductionId++,
        kind: "soldier",
        total: 100,
        remaining: 40,
        price: DEFINITIONS.soldier.cost,
      },
      {
        id: state.nextProductionId++,
        kind: "tank",
        total: 300,
        remaining: 300,
        price: DEFINITIONS.tank.cost,
      },
    );
    const resumed = restore(serialize(state));
    advance(resumed, 40);
    const producer = headquarters(resumed, 0)!;
    expect(producer.queue).toHaveLength(1);
    step(resumed);
    expect(producer.queue[0]).toMatchObject({
      total: 240,
      remaining: 239,
      started: true,
    });
  });

  it.each([
    [1, 1],
    [2, 2],
    [5, 4],
    [101, 81],
  ])(
    "rounds %i base ticks up to %i and keeps at least one tick",
    (base, expected) => {
      const { state, hq } = scenario();
      state.tick = RESEARCH_TICKS;
      state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
      const original = DEFINITIONS.soldier.buildTicks;
      try {
        DEFINITIONS.soldier.buildTicks = base;
        expect(productionDuration(state, hq, "soldier")).toBe(expected);
      } finally {
        DEFINITIONS.soldier.buildTicks = original;
      }
    },
  );

  it("applies each owner's research independently", () => {
    const { state, hq } = scenario();
    state.tick = RESEARCH_TICKS;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    expect(productionDuration(state, hq, "soldier")).toBe(80);
    expect(productionDuration(state, headquarters(state, 1), "soldier")).toBe(
      100,
    );
    expect(productionDuration(state, undefined, "soldier")).toBe(100);
  });

  it("keeps previously running work's progress if it moves behind a waiting job", () => {
    const { state, hq } = scenario();
    produce(state, 0, "tank");
    produce(state, 0);
    advance(state, 30);
    const active = hq.queue.shift()!;
    hq.queue.push(active);
    state.tick = RESEARCH_TICKS;
    state.players[0].upgrades[UPGRADE] = RESEARCH_TICKS;
    advance(state, 80);
    expect(hq.queue[0]).toMatchObject({
      kind: "tank",
      total: 300,
      remaining: 270,
      started: true,
    });
    step(state);
    expect(hq.queue[0]).toMatchObject({ total: 300, remaining: 269 });
  });

  it.each([null, "false", 0])(
    "rejects malformed production start flags %s on restore",
    (started) => {
      const { state, hq } = scenario();
      produce(state, 0);
      step(state);
      const data = JSON.parse(serialize(state));
      data.entities.find(
        (entity: { id: number }) => entity.id === hq.id,
      ).queue[0].started = started;
      expect(() => restore(JSON.stringify(data))).toThrow(
        "Invalid production start state",
      );
    },
  );

  it("rejects an unstarted job with partially consumed duration", () => {
    const { state, hq } = scenario();
    produce(state, 0);
    step(state);
    const data = JSON.parse(serialize(state));
    data.entities.find(
      (entity: { id: number }) => entity.id === hq.id,
    ).queue[0].started = false;
    expect(() => restore(JSON.stringify(data))).toThrow(
      "Invalid production start state",
    );
  });
});
