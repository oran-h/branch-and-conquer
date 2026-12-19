import { describe, expect, it } from "vitest";
import {
  canObserve,
  createGame,
  HIDDEN_SOURCE,
  inBuildArea,
  hashState,
  headquarters,
  isExplored,
  observe,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  validateCommand,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  BUILD_RADIUS_TILES,
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
  FOOTPRINT,
  HARVEST_TICKS,
  tileCenter,
  validateDefinitions,
} from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";
import { advance } from "./index";

const explored = (state: GameState, player: PlayerId) =>
  state.explored[player].reduce((sum, tile) => sum + tile, 0);

/** Moves an entity in place, as a test fixture, and lets vision update. */
function moveTo(state: GameState, id: number, tileX: number, tileY: number) {
  const entity = state.entities.find((e) => e.id === id)!;
  Object.assign(entity, tileCenter(tileX, tileY));
  step(state);
}

describe("fog of war: exploration", () => {
  it("starts with each side seeing only its own base", () => {
    const state = createGame();
    for (const player of [0, 1] as const) {
      const own = headquarters(state, player)!,
        enemy = headquarters(state, player === 0 ? 1 : 0)!;
      const home = tileOf(own),
        away = tileOf(enemy);
      expect(isExplored(state, player, home.tileX, home.tileY)).toBe(true);
      expect(isExplored(state, player, away.tileX, away.tileY)).toBe(false);
      // Every tile a building may be placed on is already explored.
      for (let y = 0; y < state.map.height; y++)
        for (let x = 0; x < state.map.width; x++)
          if (Math.hypot(x - home.tileX, y - home.tileY) <= BUILD_RADIUS_TILES)
            expect(isExplored(state, player, x, y)).toBe(true);
    }
    // The map is mirrored, so both sides start with the same amount.
    expect(explored(state, 0)).toBe(explored(state, 1));
    expect(explored(state, 0)).toBeLessThan(state.map.width * state.map.height);
  });

  it("reveals tiles within an entity's vision and never hides them again", () => {
    const state = createGame();
    const scout = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    const start = tileOf(scout);
    expect(isExplored(state, 0, 20, 14)).toBe(false);
    moveTo(state, scout.id, 20, 14);
    expect(isExplored(state, 0, 20, 14)).toBe(true);
    // Vision is a circle of the definition's radius around the scout.
    const reach = Math.floor(DEFINITIONS.soldier.vision / 1000);
    expect(isExplored(state, 0, 20 + reach, 14)).toBe(true);
    expect(isExplored(state, 0, 20 + reach + 1, 14)).toBe(false);
    const before = explored(state, 0);
    moveTo(state, scout.id, start.tileX, start.tileY);
    expect(isExplored(state, 0, 20, 14)).toBe(true);
    expect(explored(state, 0)).toBe(before);
    // The other side learns nothing from blue's scouting.
    expect(isExplored(state, 1, 20, 14)).toBe(false);
  });

  it("does not let a destroyed entity keep exploring", () => {
    const state = createGame();
    const scout = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    scout.health = 0;
    Object.assign(scout, tileCenter(20, 14));
    step(state);
    expect(isExplored(state, 0, 20, 14)).toBe(false);
  });

  it("refuses a definition whose sight would not cover its weapon's reach", () => {
    // Sentinel range + the largest unit's radius + half a tile's diagonal.
    const largest = Math.max(
      ...Object.values(DEFINITIONS)
        .filter((d) => d.category === "unit")
        .map((d) => d.radius),
    );
    const least = DEFINITIONS.soldier.weapon!.range + largest + 708;
    const sentinel = (vision: number) => () =>
      validateDefinitions({
        ...DEFINITIONS,
        soldier: { ...DEFINITIONS.soldier, vision },
      });
    expect(sentinel(least)).not.toThrow();
    expect(sentinel(least - 1)).toThrow(
      "must see any unit its weapon can reach",
    );
    expect(sentinel(3000)).toThrow("vision");
  });
});

describe("fog of war: what each player may know", () => {
  it("hides enemies on unexplored ground and shows them once explored", () => {
    const state = createGame();
    const enemyHq = headquarters(state, 1)!;
    expect(canObserve(state, 0, enemyHq)).toBe(false);
    const seen = observe(state, 0);
    expect(seen.entities.every((e) => e.owner === 0)).toBe(true);
    expect(seen.entities).toHaveLength(
      state.entities.filter((e) => e.owner === 0).length,
    );
    const scout = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    const { tileX, tileY } = tileOf(enemyHq);
    moveTo(state, scout.id, tileX - 2, tileY);
    expect(canObserve(state, 0, enemyHq)).toBe(true);
    expect(observe(state, 0).entities.some((e) => e.id === enemyHq.id)).toBe(
      true,
    );
  });

  it("sees a large building once any tile of its footprint is explored", () => {
    const state = createGame();
    const enemyHq = headquarters(state, 1)!,
      { tileX, tileY } = tileOf(enemyHq);
    // Only the footprint's west column: its centre tile stays unexplored.
    state.explored[0][tileY * state.map.width + tileX - 1] = 1;
    expect(isExplored(state, 0, tileX, tileY)).toBe(false);
    expect(canObserve(state, 0, enemyHq)).toBe(true);
  });

  it("hides the other side's mines even on explored ground", () => {
    const state = createGame();
    // Both sides explore the middle of the map, outside either build area.
    for (const owner of [0, 1] as const) {
      const scout = state.entities.find(
        (e) => e.owner === owner && e.kind === "soldier",
      )!;
      moveTo(state, scout.id, 20, 14);
    }
    state.mines.push(
      { owner: 1, tileX: 21, tileY: 14 },
      { owner: 0, tileX: 19, tileY: 14 },
    );
    for (const player of [0, 1] as const) {
      expect(isExplored(state, player, 21, 14)).toBe(true);
      expect(isExplored(state, player, 19, 14)).toBe(true);
    }
    expect(observe(state, 0).mines).toEqual([
      { owner: 0, tileX: 19, tileY: 14 },
    ]);
    expect(observe(state, 1).mines).toEqual([
      { owner: 1, tileX: 21, tileY: 14 },
    ]);
  });

  it("keeps the other side's orders, credits, research, crystals and exploration private", () => {
    const state = createGame();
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
    // Only crystal fields on explored ground are known.
    const known = seen.map.deposits.map((d) => d.id);
    expect(known).toContain(1);
    for (const deposit of state.map.deposits.filter(
      (d) => !known.includes(d.id),
    )) {
      const { tileX, tileY } = tileOf(deposit);
      expect(isExplored(state, 0, tileX, tileY)).toBe(false);
    }
    expect(known.length).toBeLessThan(state.map.deposits.length);
  });

  it("does not hide anything from the full state the simulation runs on", () => {
    const state = createGame();
    const copy = structuredClone(state);
    observe(state, 0);
    observe(state, 1);
    expect(hashState(state)).toBe(hashState(copy));
  });

  it("hides what headquarters health, smoke and Harvester loads draw from, until explored", () => {
    // These presentation consumers (#214, #197, #212) draw only the observed
    // state: an enemy headquarters and its health, a destroyed Tank's wreck
    // event, an airstrike impact and a carrying Harvester with its pickups.
    const state = createGame();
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
        // Blue does not see an impact on its unexplored ground; with the
        // ground explored it does.
        const at = (s: GameState) =>
          s.events.some((e) => e.type === "airstrike-impact");
        expect(at(observe(state, 0))).toBe(false);
        const explored = [...state.explored[0]];
        state.explored[0].fill(1);
        expect(at(observe(state, 0))).toBe(true);
        state.explored[0] = explored;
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
      expect(isExplored(state, 0, tileOf(e).tileX, tileOf(e).tileY)).toBe(
        false,
      );
    const kinds = ["destroyed", "crystal-pickup"] as const;
    for (const type of kinds) expect(red(type)).toBe(true);

    const hidden = observe(state, 0);
    expect(hidden.entities.filter((e) => e.owner === 1)).toEqual([]);
    expect(hidden.events.filter((e) => e.owner === 1)).toEqual([]);

    state.explored[0].fill(1);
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
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

describe("fog of war: orders on unexplored ground", () => {
  it("refuses an attack by id on a hidden enemy exactly like a missing id", () => {
    const state = createGame();
    const enemyHq = headquarters(state, 1)!;
    expect(canObserve(state, 0, enemyHq)).toBe(false);
    const attack = (targetId: number) => ({
      type: "attack" as const,
      playerId: 0 as const,
      tick: state.tick,
      entityIds: state.entities
        .filter((e) => e.owner === 0 && e.kind === "soldier")
        .map((e) => e.id),
      targetId,
    });
    const refused = validateCommand(state, attack(enemyHq.id));
    expect(refused.ok).toBe(false);
    // The same answer as for an id that does not exist: ids reveal nothing.
    expect(validateCommand(state, attack(9999))).toEqual(refused);
    // A blind ground order onto the same spot stays legal.
    expect(
      validateCommand(state, {
        type: "attack-move",
        playerId: 0,
        tick: state.tick,
        entityIds: attack(0).entityIds,
        destination: { x: enemyHq.x, y: enemyHq.y },
      }),
    ).toEqual({ ok: true });
  });

  it("drops an attack order when its target goes onto unexplored ground", () => {
    const state = bareGame();
    const hunter = spawnEntity(state, "soldier", 0, tileCenter(10, 13));
    const prey = spawnEntity(state, "soldier", 1, tileCenter(13, 13));
    prey.health = 100_000;
    step(state);
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [hunter.id],
        targetId: prey.id,
      }),
    ).toEqual({ ok: true });
    step(state);
    expect(hunter.order).toEqual({ type: "attack", targetId: prey.id });
    // The prey slips away onto ground blue has never explored.
    Object.assign(prey, tileCenter(30, 3));
    expect(canObserve(state, 0, prey)).toBe(false);
    const { x, y } = hunter;
    step(state);
    expect(hunter.order.type).toBe("idle");
    step(state);
    expect({ x: hunter.x, y: hunter.y }).toEqual({ x, y });
  });

  it("does not let units or defenses acquire enemies on unexplored ground", () => {
    const state = bareGame();
    const turret = spawnEntity(state, "turret", 0, tileCenter(20, 8));
    const enemy = spawnEntity(state, "soldier", 1, tileCenter(22, 8));
    enemy.health = 100_000;
    // Combat runs before this tick's vision update, so a turret that has not
    // yet explored the enemy's tile must hold fire for that one tick.
    const shots = () =>
      state.events.filter((e) => e.type === "shot" && e.entityId === turret.id)
        .length;
    step(state);
    expect(shots()).toBe(0);
    expect(canObserve(state, 0, enemy)).toBe(true);
    step(state);
    expect(shots()).toBe(1);
  });

  it("shows a shot from the shroud landing without revealing its shooter", () => {
    const state = bareGame();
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
    expect(canObserve(state, 0, tower)).toBe(false);
    const seen = observe(state, 0).events.filter((e) => e.type === "shot");
    // Main's rifle-hit details would name the tower, so they are dropped.
    expect(shot!.hit?.shooterKind).toBe("sniper-tower");
    const plain = { ...shot! };
    delete plain.hit;
    expect(seen).toEqual([
      { ...plain, from: shot!.to, entityId: HIDDEN_SOURCE },
    ]);
    expect(state.entities.some((e) => e.id === HIDDEN_SOURCE)).toBe(false);
    // Red, who fired, still sees the whole shot.
    expect(observe(state, 1).events).toContainEqual(shot);
  });

  it("shows a hidden Medic's healing on the healed unit without revealing the Medic", () => {
    const state = bareGame();
    const watcher = spawnEntity(state, "soldier", 0, tileCenter(20, 10));
    watcher.health = 100_000;
    // Red's wounded Sentinel stands in Blue's sight; its Medic is in heal
    // range of it but just outside Blue's sight.
    const patient = spawnEntity(state, "soldier", 1, tileCenter(22, 10));
    patient.health = 50;
    const medic = spawnEntity(state, "medic", 1, tileCenter(25, 11));
    const heals = () =>
      state.events.filter((e) => e.type === "heal" && e.entityId === medic.id);
    for (let i = 0; i < 40 && heals().length === 0; i++) step(state);
    expect(heals().length).toBeGreaterThan(0);
    expect(canObserve(state, 0, medic)).toBe(false);
    const seen = observe(state, 0);
    // Each heal lands on the visible patient, with no origin or healer id,
    // and the Medic's own pulse is not shown at all.
    expect(seen.events.filter((e) => e.type === "heal")).toEqual(
      heals().map((e) => ({ ...e, from: e.to, entityId: HIDDEN_SOURCE })),
    );
    expect(seen.events.some((e) => e.type === "heal-pulse")).toBe(false);
    expect(seen.events.some((e) => e.entityId === medic.id)).toBe(false);
    expect(
      seen.events.some(
        (e) =>
          (e.from.x === medic.x && e.from.y === medic.y) ||
          (e.to.x === medic.x && e.to.y === medic.y),
      ),
    ).toBe(false);
    expect(seen.entities.some((e) => e.id === medic.id)).toBe(false);
    // Red, whose Medic healed, still sees its full pulse.
    expect(
      observe(state, 1).events.some(
        (e) => e.type === "heal-pulse" && e.entityId === medic.id,
      ),
    ).toBe(true);
  });

  it("does not refuse a mine because of a hidden enemy mine on the tile", () => {
    const state = bareGame();
    state.players[0].credits = 1000;
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(20, 10));
    state.mines.push({ owner: 1, tileX: 20, tileY: 10 });
    expect(
      validateCommand(state, {
        type: "place-mine",
        playerId: 0,
        tick: state.tick,
        sentinelId: sentinel.id,
      }),
    ).toEqual({ ok: true });
  });

  it("refuses mines wherever the enemy could build, so placement never finds one", () => {
    for (const owner of [0, 1] as const) {
      const state = bareGame();
      state.players[owner].credits = 1000;
      const enemy = owner === 0 ? 1 : 0;
      const sentinel = spawnEntity(state, "soldier", owner, tileCenter(20, 10));
      const mineAt = (tileX: number, tileY: number) => {
        Object.assign(sentinel, tileCenter(tileX, tileY));
        return validateCommand(state, {
          type: "place-mine",
          playerId: owner,
          tick: state.tick,
          sentinelId: sentinel.id,
        });
      };
      // Every tile any enemy building could cover from a legal site centre.
      const home = tileOf(headquarters(state, enemy)!);
      const covered = new Set<string>();
      for (const kind of CONSTRUCTIBLE_KINDS) {
        const half = FOOTPRINT[kind];
        for (let y = 0; y < state.map.height; y++)
          for (let x = 0; x < state.map.width; x++)
            if (
              Math.hypot(x - home.tileX, y - home.tileY) <= BUILD_RADIUS_TILES
            )
              for (let dy = -half; dy <= half; dy++)
                for (let dx = -half; dx <= half; dx++)
                  covered.add(`${x + dx},${y + dy}`);
      }
      expect(covered.size).toBeGreaterThan(150);
      for (const tile of covered) {
        const [x, y] = tile.split(",").map(Number) as [number, number];
        if (x < 0 || y < 0 || x >= state.map.width || y >= state.map.height)
          continue;
        expect(mineAt(x, y)).toEqual({
          ok: false,
          reason: "Too close to the enemy base.",
        });
      }
      // The middle of the map, and the owner's own base, stay open.
      expect(mineAt(20, 14)).toEqual({ ok: true });
      const own = tileOf(headquarters(state, owner)!);
      expect(mineAt(own.tileX, own.tileY + 3)).toEqual({ ok: true });
    }
  });

  it("lets an airstrike fly blind onto unexplored ground", () => {
    const state = createGame();
    state.players[0].credits = 1000;
    const enemyHq = headquarters(state, 1)!,
      { tileX, tileY } = tileOf(enemyHq);
    expect(isExplored(state, 0, tileX, tileY)).toBe(false);
    const result = submitCommand(state, {
      type: "airstrike",
      playerId: 0,
      tick: state.tick,
      headquartersId: headquarters(state, 0)!.id,
      tileX,
      tileY,
    });
    expect(result).toEqual({ ok: true });
    step(state);
    expect(state.airstrikes).toHaveLength(1);
    // Blue follows its own flight; red sees it because it targets red's base.
    expect(observe(state, 0).airstrikes).toHaveLength(1);
    expect(observe(state, 1).airstrikes).toHaveLength(1);
  });
});

describe("fog of war: snapshots and replays", () => {
  it("restores an older snapshot without exploration from what its entities see", () => {
    const state = createGame();
    const scout = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    Object.assign(scout, tileCenter(20, 14));
    const old = JSON.parse(serialize(state)) as Partial<GameState>;
    delete old.explored;
    const restored = restore(JSON.stringify(old));
    expect(isExplored(restored, 0, 20, 14)).toBe(true);
    expect(isExplored(restored, 1, 20, 14)).toBe(false);
  });

  it("keeps an older snapshot's enemy mine in your build area, and shows it to you", () => {
    // Before this rule, a mine could be laid next to the enemy base. Such a
    // snapshot still loads with every mine kept; the one inside blue's build
    // area is shown to blue, since building placement would find it anyway.
    const state = createGame();
    const home = tileOf(headquarters(state, 0)!);
    const legacy = {
        owner: 1 as const,
        tileX: home.tileX + 4,
        tileY: home.tileY + 1,
      },
      far = { owner: 1 as const, tileX: 20, tileY: 14 };
    expect(siteCheck(state, 0, "turret", legacy.tileX, legacy.tileY)).toEqual({
      ok: true,
    });
    const old = JSON.parse(serialize(state)) as Partial<GameState>;
    delete old.explored;
    old.mines = [legacy, far];
    const restored = restore(JSON.stringify(old));
    expect(restored.mines).toEqual([legacy, far]);
    for (let i = 0; i < 20; i++) step(restored);
    expect(restored.mines).toEqual([legacy, far]);
    // Blue sees the old mine at its base, and never the one on the route.
    expect(observe(restored, 0).mines).toEqual([legacy]);
    expect(observe(restored, 1).mines).toEqual([legacy, far]);
    // A new mine there is still refused.
    expect(inBuildArea(restored, 0, legacy.tileX, legacy.tileY)).toBe(true);
  });

  it.each([
    ["not a pair", [[]]],
    ["the wrong size", [[1], [1]]],
    ["a value other than 0 or 1", null],
  ])("rejects exploration that is %s", (_, explored) => {
    const state = createGame();
    const snapshot = JSON.parse(serialize(state)) as GameState;
    if (explored) snapshot.explored = explored as GameState["explored"];
    else snapshot.explored[0][0] = 2;
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Invalid explored tiles",
    );
  });
});

describe("fog of war: the end of the match", () => {
  it("reveals the whole battlefield to both players once the match ends", () => {
    const state = createGame();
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
    }
    // The real exploration is untouched.
    expect(state.explored[0].every((t) => t === 1)).toBe(false);
  });
});

describe("fog of war: the computer opponent plays fair", () => {
  it("issues the same orders whatever lies on ground it has not explored", () => {
    const state = createGame();
    advance(state, 400, [1]);
    // Red's own crystal field runs dry, so its harvester needs a new one.
    state.map.deposits.find((d) => d.id === 2)!.amount = 0;
    for (const e of state.entities)
      if (e.owner === 1 && e.kind === "harvester") e.order = { type: "idle" };
    const hidden = structuredClone(state);
    // Blue units appear and a far crystal field empties, all on tiles red
    // has not explored.
    for (const [x, y] of [
      [20, 14],
      [15, 20],
      [12, 6],
    ] as const) {
      expect(isExplored(hidden, 1, x, y)).toBe(false);
      spawnEntity(hidden, "soldier", 0, tileCenter(x, y));
    }
    const far = hidden.map.deposits.find((d) => d.id === 4)!,
      farTile = tileOf(far);
    expect(isExplored(hidden, 1, farTile.tileX, farTile.tileY)).toBe(false);
    far.amount = 0;
    const ai = new SkirmishOpponent();
    for (let i = 0; i < 400; i += 20) {
      state.tick = hidden.tick = 400 + i;
      expect(ai.commands(hidden, 1)).toEqual(ai.commands(state, 1));
    }
  });

  it("attacks the mirrored start before it has seen the enemy base", () => {
    const state = createGame();
    // Enough idle Sentinels for an assault, at the first attack tick.
    for (let i = 0; i < 4; i++)
      spawnEntity(state, "soldier", 1, tileCenter(33, 10 + i));
    state.tick = 1800;
    const enemyHq = headquarters(state, 0)!;
    expect(canObserve(state, 1, enemyHq)).toBe(false);
    const assault = new SkirmishOpponent()
      .commands(state, 1)
      .find((c) => c.type === "attack-move" && c.entityIds.length > 1);
    expect(assault).toMatchObject({
      destination: { x: enemyHq.x, y: enemyHq.y },
    });
  });

  it("counts its scout toward an assault and sends it along", () => {
    const state = createGame();
    for (let i = 0; i < 4; i++)
      spawnEntity(state, "soldier", 1, tileCenter(33, 10 + i));
    const sentinels = state.entities.filter(
      (e) => e.owner === 1 && e.kind === "soldier",
    );
    // Before the first assault, the longest-serving Sentinel scouts.
    state.tick = 1780;
    expect(
      new SkirmishOpponent()
        .commands(state, 1)
        .filter((c) => c.type === "attack-move"),
    ).toMatchObject([{ entityIds: [sentinels[0]!.id] }]);
    // The assault takes every fighter, scout included, and no scouting
    // order pulls the scout away.
    state.tick = 1800;
    expect(
      new SkirmishOpponent()
        .commands(state, 1)
        .filter((c) => c.type === "attack-move"),
    ).toMatchObject([{ entityIds: sentinels.map((e) => e.id) }]);
  });

  it("stops scouting when the only unexplored ground cannot be reached", () => {
    const state = createGame();
    spawnEntity(state, "soldier", 1, tileCenter(33, 10));
    spawnEntity(state, "soldier", 1, tileCenter(33, 11));
    const { width } = state.map;
    // Everything is explored except one walkable tile.
    state.explored[1] = state.explored[1].map(() => 1);
    state.explored[1][14 * width + 20] = 0;
    state.tick = 40;
    const scout = () =>
      new SkirmishOpponent()
        .commands(state, 1)
        .filter((c) => c.type === "attack-move");
    expect(scout()).toMatchObject([{ destination: tileCenter(20, 14) }]);
    // Rocks enclose it: no path leads there, so no Sentinel is sent.
    for (const [x, y] of [
      [20, 13],
      [21, 14],
      [20, 15],
      [19, 14],
    ] as const)
      state.map.terrain[y * width + x] = 1;
    expect(scout()).toEqual([]);
  });

  it("scouts with one Sentinel and finds another crystal field", () => {
    const state = createGame();
    const known = () => observe(state, 1).map.deposits.map((d) => d.id).length;
    const before = known(),
      start = explored(state, 1);
    advance(state, 2400, [1]);
    expect(explored(state, 1)).toBeGreaterThan(start * 2);
    expect(known()).toBeGreaterThan(before);
  });

  it("does not send harvesters to crystal fields it has not found", () => {
    const state = createGame();
    // Red's own field is empty; the others are still unexplored.
    state.map.deposits.find((d) => d.id === 2)!.amount = 0;
    for (const deposit of state.map.deposits.filter((d) => d.id !== 2)) {
      const { tileX, tileY } = tileOf(deposit);
      expect(isExplored(state, 1, tileX, tileY)).toBe(false);
    }
    const harvester = state.entities.find(
      (e) => e.owner === 1 && e.kind === "harvester",
    )!;
    harvester.order = { type: "idle" };
    expect(
      new SkirmishOpponent()
        .commands(state, 1)
        .filter((c) => c.type === "harvest"),
    ).toEqual([]);
  });
});

describe("fog of war: global creation counters (#849)", () => {
  it.each([0, 1] as const)(
    "hides opponent entity and production counter changes from player %i, including during a scan",
    (observer) => {
      const hiddenOwner: PlayerId = observer === 0 ? 1 : 0;
      const setup = () => {
        const state = createGame(42);
        // Remove mobile scouts/harvesters so only HQs exist and neither side sees the other.
        state.entities = state.entities.filter(
          (e) => e.kind === "headquarters",
        );
        state.players[0].credits = 1000;
        state.players[1].credits = 1000;
        return state;
      };

      const baseline = setup();
      const withHiddenActivity = setup();
      const hiddenHq = headquarters(withHiddenActivity, hiddenOwner)!;

      // Queue hidden production (advances nextProductionId) and spawn a hidden entity (advances nextId).
      expect(
        submitCommand(withHiddenActivity, {
          type: "produce",
          playerId: hiddenOwner,
          tick: withHiddenActivity.tick,
          headquartersId: hiddenHq.id,
          kind: "soldier",
        }).ok,
      ).toBe(true);
      step(withHiddenActivity);
      step(baseline);

      // Finish production of a second hidden unit so nextId advances via production too.
      advance(withHiddenActivity, DEFINITIONS.soldier.buildTicks);
      advance(baseline, DEFINITIONS.soldier.buildTicks);
      spawnEntity(withHiddenActivity, "soldier", hiddenOwner, {
        x: hiddenHq.x,
        y: hiddenHq.y,
      });

      expect(withHiddenActivity.nextId).toBeGreaterThan(baseline.nextId);
      expect(withHiddenActivity.nextProductionId).toBeGreaterThan(
        baseline.nextProductionId,
      );

      const observedBaseline = observe(baseline, observer);
      const observedHidden = observe(withHiddenActivity, observer);
      expect(observedBaseline.nextId).toBe(0);
      expect(observedBaseline.nextProductionId).toBe(0);
      expect(observedHidden.nextId).toBe(0);
      expect(observedHidden.nextProductionId).toBe(0);
      expect(serialize(observedHidden)).toBe(serialize(observedBaseline));
      expect(hashState(observedHidden)).toBe(hashState(observedBaseline));

      // Active map scan also keeps global counters sanitized.
      withHiddenActivity.players[observer].scanUntil =
        withHiddenActivity.tick + 10;
      baseline.players[observer].scanUntil = baseline.tick + 10;
      expect(observe(withHiddenActivity, observer).nextId).toBe(0);
      expect(observe(withHiddenActivity, observer).nextProductionId).toBe(0);
    },
  );

  it("keeps owned production IDs, authoritative counters, and snapshot continuation intact", () => {
    const state = createGame(42);
    const control = createGame(42);
    const initialNextId = state.nextId;
    const initialNextProdId = state.nextProductionId;

    const blueHq = headquarters(state, 0)!;
    const controlHq = headquarters(control, 0)!;
    const order = {
      type: "produce" as const,
      playerId: 0 as const,
      tick: state.tick,
      headquartersId: blueHq.id,
      kind: "soldier" as const,
    };
    expect(submitCommand(state, order).ok).toBe(true);
    expect(
      submitCommand(control, { ...order, headquartersId: controlHq.id }).ok,
    ).toBe(true);

    step(state);
    step(control);

    expect(state.nextProductionId).toBe(initialNextProdId + 1);
    const seen = observe(state, 0);
    expect(seen.nextId).toBe(0);
    expect(seen.nextProductionId).toBe(0);
    expect(headquarters(seen, 0)!.queue[0]!.id).toBe(initialNextProdId);

    // Observing never mutates authoritative state or affects snapshot continuation.
    advance(state, DEFINITIONS.soldier.buildTicks);
    advance(control, DEFINITIONS.soldier.buildTicks);
    expect(state.nextId).toBe(initialNextId + 1);

    const restored = restore(serialize(state));
    advance(restored, 20);
    advance(control, 20);
    expect(hashState(restored)).toBe(hashState(control));
  });
});
