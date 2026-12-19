/**
 * The scenarios of fog-of-war.test.ts that differ with live sight (#358),
 * every game created with it on (`createLiveGame`); fog-of-war.test.ts keeps
 * the permanent shroud's, unchanged. The ones live sight does not change run
 * there only.
 */
import { describe, expect, it } from "vitest";
import {
  canObserve,
  HIDDEN_SOURCE,
  headquarters,
  isExplored,
  isVisible,
  observe,
  revealVision,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  validateCommand,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import { HARVEST_TICKS, tileCenter } from "@bac/content";
import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { advance } from "./index";
import { createLiveGame } from "./explore";

const explored = (state: GameState, player: PlayerId) =>
  state.explored[player].reduce((sum, tile) => sum + tile, 0);

/** Moves an entity in place, as a test fixture, and lets vision update. */
function moveTo(state: GameState, id: number, tileX: number, tileY: number) {
  const entity = state.entities.find((e) => e.id === id)!;
  Object.assign(entity, tileCenter(tileX, tileY));
  step(state);
}

describe("fog of war: what each player may know, with live sight", () => {
  it("sees a large building once any tile of its footprint is in sight", () => {
    const state = createLiveGame();
    const enemyHq = headquarters(state, 1)!,
      { tileX, tileY } = tileOf(enemyHq);
    // Staged: only the footprint's west column is in sight, not its centre.
    state.visible[0][tileY * state.map.width + tileX - 1] = 1;
    expect(isVisible(state, 0, tileX, tileY)).toBe(false);
    expect(canObserve(state, 0, enemyHq)).toBe(true);
  });

  it("keeps the other side's orders, credits, research, sight and memory private", () => {
    const state = createLiveGame();
    state.players[1].credits = 999;
    state.players[1].upgrades = { "sentinel-weapons": 600 };
    submitCommand(state, {
      type: "produce",
      playerId: 1,
      tick: state.tick,
      headquartersId: headquarters(state, 1)!.id,
      kind: "soldier",
    });
    const seen = observe(state, 0);
    expect(seen.commands).toEqual([]);
    expect(seen.players[1].credits).toBe(0);
    expect(seen.players[1].upgrades).toEqual({});
    expect(seen.players[0]).toBe(state.players[0]);
    expect(seen.explored[1]).toEqual([]);
    expect(seen.visible[1]).toEqual([]);
    expect(seen.rememberedBuildings[1]).toEqual([]);
    expect(seen.rememberedDeposits[1]).toEqual([]);
    // The map is public (#358): every crystal field is known, and one out of
    // sight at the amount last seen, here the full amount every match starts
    // with, not what Red has mined since.
    expect(seen.map.deposits.map((d) => d.id)).toEqual(
      state.map.deposits.map((d) => d.id),
    );
    const red = state.map.deposits.find((d) => d.id === 2)!,
      { tileX, tileY } = tileOf(red);
    expect(isVisible(state, 0, tileX, tileY)).toBe(false);
    const full = red.amount;
    red.amount -= 500;
    expect(observe(state, 0).map.deposits.find((d) => d.id === 2)!.amount).toBe(
      full,
    );
    expect(observe(state, 1).map.deposits.find((d) => d.id === 2)!.amount).toBe(
      full - 500,
    );
  });

  it("hides what headquarters health, smoke and Harvester loads draw from, until seen", () => {
    // These presentation consumers (#214, #197, #212) draw only the observed
    // state: an enemy headquarters and its health, a destroyed Tank's wreck
    // event, an airstrike impact and a carrying Harvester with its pickups.
    const state = createLiveGame();
    const enemyHq = headquarters(state, 1)!,
      { tileX, tileY } = tileOf(enemyHq);
    enemyHq.health -= 100;
    const tank = spawnEntity(state, "tank", 1, tileCenter(tileX - 3, tileY));
    state.players[1].credits = 1000;
    expect(
      submitCommand(state, {
        type: "airstrike",
        playerId: 1,
        tick: state.tick,
        headquartersId: enemyHq.id,
        tileX: tileX - 3,
        tileY: tileY + 3,
      }),
    ).toEqual({ ok: true });
    expect(isExplored(state, 0, tileX - 3, tileY + 3)).toBe(false);
    const red = (type: string) =>
      state.events.some((e) => e.owner === 1 && e.type === type);
    // Let the strike land before staging the pickup and destruction together.
    let impact = false;
    for (let t = 0; t < 3000 && !impact; t++) {
      step(state);
      if (!impact && red("airstrike-impact")) {
        impact = true;
        // Blue does not see an impact out of its sight; staged with the
        // ground in sight it does.
        const at = (s: GameState) =>
          s.events.some((e) => e.type === "airstrike-impact");
        expect(at(observe(state, 0))).toBe(false);
        const visible = [...state.visible[0]];
        state.visible[0].fill(1);
        expect(at(observe(state, 0))).toBe(true);
        state.visible[0] = visible;
      }
    }
    expect(impact).toBe(true);
    const harvester = state.entities.find(
      (e) => e.owner === 1 && e.kind === "harvester",
    )!;
    const deposit = state.map.deposits.find((d) => d.id === 2)!;
    Object.assign(harvester, {
      x: deposit.x,
      y: deposit.y,
      cargo: 0,
      harvestProgress: HARVEST_TICKS - 1,
      order: { type: "harvest", depositId: deposit.id },
    });
    tank.health = 0;
    step(state);
    expect(harvester.cargo).toBeGreaterThan(0);
    for (const e of [enemyHq, harvester])
      expect(isVisible(state, 0, tileOf(e).tileX, tileOf(e).tileY)).toBe(false);
    const kinds = ["destroyed", "crystal-pickup"] as const;
    for (const type of kinds) expect(red(type)).toBe(true);

    const hidden = observe(state, 0);
    expect(hidden.entities.filter((e) => e.owner === 1)).toEqual([]);
    expect(hidden.events.filter((e) => e.owner === 1)).toEqual([]);

    // Staged: everything in Blue's sight.
    state.visible[0].fill(1);
    const shown = observe(state, 0);
    expect(shown.entities.some((e) => e.id === enemyHq.id)).toBe(true);
    expect(shown.entities.find((e) => e.id === enemyHq.id)!.health).toBe(
      enemyHq.maxHealth - 100,
    );
    expect(shown.entities.some((e) => e.id === harvester.id)).toBe(true);
    for (const type of kinds)
      expect(shown.events.some((e) => e.owner === 1 && e.type === type)).toBe(
        true,
      );
  });
});

/** Only the two headquarters remain, so a scenario controls who sees what. */
function bareGame(): GameState {
  const state = createLiveGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

describe("fog of war: snapshots and replays, with live sight", () => {
  it.each([
    ["not a pair", [[]]],
    ["the wrong size", [[1], [1]]],
    ["a value other than 0 or 1", null],
  ])("rejects exploration that is %s", (_, explored) => {
    const state = createLiveGame();
    const snapshot = JSON.parse(serialize(state)) as GameState;
    if (explored) snapshot.explored = explored as GameState["explored"];
    else snapshot.explored[0][0] = 2;
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Invalid explored tiles",
    );
  });

  it.each([
    ["not a pair", [[]]],
    ["the wrong size", [[1], [1]]],
    ["a value other than 0 or 1", null],
  ])("rejects sight that is %s", (_, visible) => {
    const state = createLiveGame();
    const snapshot = JSON.parse(serialize(state)) as GameState;
    if (visible) snapshot.visible = visible as GameState["visible"];
    else snapshot.visible[0][0] = 2;
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Invalid visible tiles",
    );
  });

  it.each([
    [
      "a building remembered by its own side",
      (s: GameState) => {
        s.rememberedBuildings[0].push({
          id: 1,
          kind: "turret",
          owner: 0,
          x: 500,
          y: 500,
        });
      },
    ],
    [
      "a remembered unit",
      (s: GameState) => {
        s.rememberedBuildings[0].push({
          id: 1,
          kind: "soldier",
          owner: 1,
          x: 500,
          y: 500,
        });
      },
    ],
    [
      "a fractional position",
      (s: GameState) => {
        s.rememberedBuildings[0].push({
          id: 1,
          kind: "turret",
          owner: 1,
          x: 0.5,
          y: 500,
        });
      },
    ],
    [
      "a negative crystal amount",
      (s: GameState) => {
        s.rememberedDeposits[1][0]!.amount = -1;
      },
    ],
    [
      "not a pair",
      (s: GameState) => {
        (s as { rememberedDeposits: unknown }).rememberedDeposits = [[]];
      },
    ],
  ])("rejects sight memory with %s", (_, corrupt) => {
    const snapshot = JSON.parse(serialize(createLiveGame())) as GameState;
    corrupt(snapshot);
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Invalid sight memory",
    );
  });

  it("restores an older snapshot without sight or memory from what its entities see now", () => {
    const state = bareGame();
    spawnEntity(state, "soldier", 0, tileCenter(20, 14));
    const turret = spawnEntity(state, "turret", 1, tileCenter(25, 14));
    step(state);
    const old = JSON.parse(serialize(state)) as Partial<GameState>;
    delete old.visible;
    delete old.rememberedBuildings;
    delete old.rememberedDeposits;
    const restored = restore(JSON.stringify(old));
    // Sight is rebuilt from where everyone stands, as the tick left it.
    expect(restored.visible).toEqual(state.visible);
    expect(restored.rememberedBuildings[0]).toEqual([
      { id: turret.id, kind: "turret", owner: 1, x: turret.x, y: turret.y },
    ]);
    // Crystal fields start from their current amounts, as a new match does.
    expect(restored.rememberedDeposits[0]).toEqual(
      state.map.deposits.map(({ id, amount }) => ({ id, amount })),
    );
    for (let i = 0; i < 20; i++) {
      step(state);
      step(restored);
    }
    expect(restored.visible).toEqual(state.visible);
    expect(restored.rememberedBuildings).toEqual(state.rememberedBuildings);
  });
});

describe("fog of war: the end of the match, with live sight", () => {
  it("reveals the whole battlefield to both players once the match ends", () => {
    const state = createLiveGame();
    const red = headquarters(state, 1)!,
      blue = headquarters(state, 0)!;
    state.mines.push({ owner: 1, tileX: 20, tileY: 14 });
    expect(observe(state, 0).entities).not.toContain(red);
    blue.health = 0;
    step(state);
    expect(state.outcome).toBe("red");
    for (const player of [0, 1] as const) {
      const seen = observe(state, player);
      expect(seen.entities).toEqual(state.entities);
      expect(seen.mines).toEqual(state.mines);
      expect(seen.map.deposits).toEqual(state.map.deposits);
      expect(seen.explored[player].every((t) => t === 1)).toBe(true);
      expect(seen.visible[player].every((t) => t === 1)).toBe(true);
      expect(seen.rememberedBuildings[player]).toEqual([]);
    }
    // The real exploration and sight are untouched.
    expect(state.explored[0].every((t) => t === 1)).toBe(false);
    expect(state.visible[0].every((t) => t === 1)).toBe(false);
  });
});

describe("fog of war: the computer opponent plays fair, with live sight", () => {
  it("scouts with one Sentinel and explores the battlefield", () => {
    const state = createLiveGame();
    const start = explored(state, 1);
    advance(state, 2400, [1]);
    expect(explored(state, 1)).toBeGreaterThan(start * 2);
  });

  it("knows every crystal field from the start, as the player does, and harvests another when its own runs dry", () => {
    // The map is public (#358): an unexplored field is known at the amount
    // every match starts with, so the opponent needs no scouting to use it.
    const state = createLiveGame();
    state.map.deposits.find((d) => d.id === 2)!.amount = 0;
    for (const deposit of state.map.deposits.filter((d) => d.id !== 2)) {
      const { tileX, tileY } = tileOf(deposit);
      expect(isExplored(state, 1, tileX, tileY)).toBe(false);
    }
    for (const player of [0, 1] as const)
      expect(observe(state, player).map.deposits.length).toBe(
        state.map.deposits.length,
      );
    const harvester = state.entities.find(
      (e) => e.owner === 1 && e.kind === "harvester",
    )!;
    harvester.order = { type: "idle" };
    const harvest = new SkirmishOpponent()
      .commands(state, 1)
      .filter((c) => c.type === "harvest");
    expect(harvest).toHaveLength(1);
    const order = harvest[0] as Extract<GameCommand, { type: "harvest" }>;
    expect(order.entityIds).toEqual([harvester.id]);
    expect(state.map.deposits.map((d) => d.id)).toContain(order.depositId);
    expect(order.depositId).not.toBe(2);
  });
});

describe("fog of war: live sight (#358)", () => {
  /** The reason an attack on an id that does not exist is refused with. */
  const missing = (state: GameState, attackers: number[]) =>
    validateCommand(state, {
      type: "attack",
      playerId: 0,
      tick: state.tick,
      entityIds: attackers,
      targetId: 99_999,
    });

  it("hides an enemy that leaves sight, though its ground stays explored, and shows it when seen again", () => {
    const state = bareGame();
    const scout = spawnEntity(state, "soldier", 0, tileCenter(20, 14));
    // Unarmed, so the scenario is only about sight.
    const enemy = spawnEntity(state, "harvester", 1, tileCenter(24, 14));
    enemy.order = { type: "idle" };
    step(state);
    expect(canObserve(state, 0, enemy)).toBe(true);
    expect(observe(state, 0).entities.some((e) => e.id === enemy.id)).toBe(
      true,
    );
    // The scout walks away: the enemy's tile is explored, but out of sight.
    moveTo(state, scout.id, 12, 14);
    expect(isExplored(state, 0, 24, 14)).toBe(true);
    expect(isVisible(state, 0, 24, 14)).toBe(false);
    expect(canObserve(state, 0, enemy)).toBe(false);
    expect(observe(state, 0).entities).not.toContain(enemy);
    moveTo(state, scout.id, 20, 14);
    expect(canObserve(state, 0, enemy)).toBe(true);
    expect(observe(state, 0).entities.some((e) => e.id === enemy.id)).toBe(
      true,
    );
  });

  it("rebuilds sight every tick: a destroyed entity sees nothing", () => {
    const state = bareGame();
    const scout = spawnEntity(state, "soldier", 0, tileCenter(20, 14));
    step(state);
    expect(isVisible(state, 0, 20, 14)).toBe(true);
    scout.health = 0;
    step(state);
    expect(isVisible(state, 0, 20, 14)).toBe(false);
    expect(isExplored(state, 0, 20, 14)).toBe(true);
  });

  it("drops an attack order once nobody on the attacker's side sees the target, even on explored ground", () => {
    const run = (allySees: boolean) => {
      const state = bareGame();
      const attacker = spawnEntity(state, "soldier", 0, tileCenter(20, 14));
      if (allySees) spawnEntity(state, "soldier", 0, tileCenter(30, 11));
      const prey = spawnEntity(state, "harvester", 1, tileCenter(24, 14));
      prey.order = { type: "idle" };
      step(state);
      expect(
        submitCommand(state, {
          type: "attack",
          playerId: 0,
          tick: state.tick,
          entityIds: [attacker.id],
          targetId: prey.id,
        }).ok,
      ).toBe(true);
      // Staged: Blue has explored everywhere, so only sight decides.
      state.explored[0].fill(1);
      Object.assign(prey, tileCenter(30, 14));
      step(state);
      return attacker.order;
    };
    expect(run(false)).toEqual({ type: "idle" });
    // An ally's sight counts: the order is kept while anyone sees the target.
    expect(run(true)).toMatchObject({ type: "attack" });
  });

  it("refuses an attack by id on an enemy nobody sees, on explored ground, exactly like a missing id", () => {
    const state = bareGame();
    const raider = spawnEntity(state, "soldier", 0, tileCenter(20, 14));
    // A Harvester eight tiles away: further than the raider can see.
    const harvester = spawnEntity(state, "harvester", 1, tileCenter(28, 14));
    harvester.order = { type: "idle" };
    state.explored[0].fill(1);
    step(state);
    expect(isVisible(state, 0, 28, 14)).toBe(false);
    const refused = validateCommand(state, {
      type: "attack",
      playerId: 0,
      tick: state.tick,
      entityIds: [raider.id],
      targetId: harvester.id,
    });
    expect(refused.ok).toBe(false);
    expect(missing(state, [raider.id])).toEqual(refused);
  });

  it("remembers an enemy building where it was seen, without its health, until its tile is seen again", () => {
    const state = bareGame();
    const scout = spawnEntity(state, "soldier", 0, tileCenter(20, 14));
    // Five tiles away: in the scout's sight, beyond the Turret's reach.
    const turret = spawnEntity(state, "turret", 1, tileCenter(25, 14));
    const memory = {
      id: turret.id,
      kind: "turret",
      owner: 1,
      x: turret.x,
      y: turret.y,
    };
    step(state);
    expect(state.rememberedBuildings[0]).toEqual([memory]);
    // While in sight it is a real entity, not a memory.
    expect(observe(state, 0).entities.some((e) => e.id === turret.id)).toBe(
      true,
    );
    expect(observe(state, 0).rememberedBuildings[0]).toEqual([]);

    moveTo(state, scout.id, 12, 14);
    const away = observe(state, 0);
    expect(away.entities).not.toContain(turret);
    // Only what it is and where: no health, construction or anything current.
    expect(away.rememberedBuildings[0]).toEqual([memory]);
    // An attack by id on the memory is refused like a missing id.
    const attack = validateCommand(state, {
      type: "attack",
      playerId: 0,
      tick: state.tick,
      entityIds: [scout.id],
      targetId: turret.id,
    });
    expect(attack.ok).toBe(false);
    expect(missing(state, [scout.id])).toEqual(attack);

    // Damaged, then destroyed, out of sight: the memory does not change.
    turret.health -= 100;
    step(state);
    expect(observe(state, 0).rememberedBuildings[0]).toEqual([memory]);
    turret.health = 0;
    step(state);
    expect(state.entities).not.toContain(turret);
    expect(observe(state, 0).rememberedBuildings[0]).toEqual([memory]);
    // Red never remembers its own buildings.
    expect(state.rememberedBuildings[1]).toEqual([]);

    // Seeing the tile again shows that it is gone.
    moveTo(state, scout.id, 20, 14);
    expect(state.rememberedBuildings[0]).toEqual([]);
    expect(observe(state, 0).rememberedBuildings[0]).toEqual([]);
  });

  it("keeps a crystal field's amount as last seen while it is out of sight", () => {
    const state = bareGame();
    const scout = spawnEntity(state, "soldier", 0, tileCenter(30, 24));
    const field = state.map.deposits.find((d) => d.id === 3)!;
    step(state);
    const amount = () =>
      observe(state, 0).map.deposits.find((d) => d.id === 3)!.amount;
    field.amount -= 1000;
    step(state);
    const seen = field.amount;
    expect(amount()).toBe(seen);
    moveTo(state, scout.id, 20, 14);
    expect(isVisible(state, 0, 32, 24)).toBe(false);
    field.amount -= 2000;
    expect(amount()).toBe(seen);
    moveTo(state, scout.id, 30, 24);
    expect(amount()).toBe(field.amount);
  });

  it("shows a shot from out of sight on explored ground landing without revealing its shooter", () => {
    const state = bareGame();
    state.explored[0].fill(1);
    const target = spawnEntity(state, "soldier", 0, tileCenter(20, 10));
    target.health = 100_000;
    // Six tiles away: inside the tower's reach, outside the Sentinel's sight.
    const tower = spawnEntity(state, "sniper-tower", 1, tileCenter(20, 4));
    let shot;
    for (let i = 0; i < 40 && !shot; i++) {
      step(state);
      shot = state.events.find(
        (e) => e.type === "shot" && e.entityId === tower.id,
      );
    }
    expect(shot).toBeDefined();
    expect(isExplored(state, 0, 20, 4)).toBe(true);
    expect(canObserve(state, 0, tower)).toBe(false);
    const seen = observe(state, 0).events.filter((e) => e.type === "shot");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ from: shot!.to, entityId: HIDDEN_SOURCE });
    expect(seen[0]!.hit).toBeUndefined();
  });

  it("gives the opponent the same orders whatever stands on explored ground it does not see", () => {
    const state = createLiveGame();
    advance(state, 400, [1]);
    // Staged: Red has explored everywhere, but sees only around its units.
    state.explored[1].fill(1);
    const hidden = structuredClone(state);
    const added: Entity[] = [];
    for (const [x, y] of [
      [20, 14],
      [15, 20],
      [36, 30],
    ] as const)
      added.push(
        spawnEntity(hidden, "soldier", 0, tileCenter(x, y)),
        spawnEntity(hidden, "turret", 0, tileCenter(x + 1, y + 2)),
      );
    revealVision(hidden);
    revealVision(state);
    // Every added unit and building stands where Red has explored, unseen.
    for (const e of added) {
      const { tileX, tileY } = tileOf(e);
      expect(isExplored(hidden, 1, tileX, tileY)).toBe(true);
      expect(canObserve(hidden, 1, e)).toBe(false);
    }
    const ai = new SkirmishOpponent();
    for (let i = 0; i < 400; i += 20) {
      state.tick = hidden.tick = 400 + i;
      expect(ai.commands(hidden, 1)).toEqual(ai.commands(state, 1));
    }
  });
});
