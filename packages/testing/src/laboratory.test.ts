import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  LABORATORY_KINDS,
  LABORATORY_SQUAD_LIMIT,
  LABORATORY_TICK_LIMIT,
  laboratorySlot,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  createLaboratory,
  hashState,
  laboratoryResult,
  restore,
  revealVision,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  validateLaboratorySetup,
} from "@bac/simulation";
import { LaboratoryPolicy, playLaboratory } from "@bac/computer-ai";
import {
  TERRAIN_OPEN,
  TILE,
  type Entity,
  type GameState,
  type UnitKind,
} from "@bac/shared";

// Combat laboratory (#629): two small squads, one open arena, ordinary rules.

const squad = (kind: UnitKind, count: number): UnitKind[] =>
  Array<UnitKind>(count).fill(kind);

const units = (state: GameState, owner: 0 | 1): Entity[] =>
  state.entities.filter((e) => e.owner === owner);

describe("combat laboratory setup", () => {
  it("offers ground combat units only", () => {
    expect(LABORATORY_KINDS).toEqual(
      expect.arrayContaining(["soldier", "tank", "artillery", "rpg-soldier"]),
    );
    for (const kind of [
      "harvester",
      "heavy-harvester",
      "bulldozer",
      "troop-transport",
      "anti-tank-drone",
      "aircraft",
      "uav",
      "gunboat",
      "headquarters",
      "turret",
    ])
      expect(LABORATORY_KINDS).not.toContain(kind);
  });

  it.each([
    ["no squads", {}],
    ["one squad", { squads: [["soldier"]] }],
    ["an empty squad", { squads: [["soldier"], []] }],
    [
      "a squad over the limit",
      { squads: [squad("soldier", LABORATORY_SQUAD_LIMIT + 1), ["soldier"]] },
    ],
    ["a worker", { squads: [["harvester"], ["soldier"]] }],
    ["an aircraft", { squads: [["soldier"], ["aircraft"]] }],
    ["an unknown kind", { squads: [["soldier"], ["dragon"]] }],
    ["an extra field", { squads: [["soldier"], ["soldier"]], credits: 1 }],
    ["a non-object", "soldier"],
    ["null", null],
  ])("rejects a setup with %s", (_, input) => {
    expect(() => validateLaboratorySetup(input)).toThrow(RangeError);
    expect(() => createLaboratory(input)).toThrow(RangeError);
  });

  it("is not a mode of an ordinary match", () => {
    expect(() => createGame(2026, undefined, "laboratory")).toThrow(
      "Unsupported game mode",
    );
  });

  it("places both full squads on half-turn twin tiles of an open arena", () => {
    const setup = {
      squads: [squad("soldier", 8), squad("tank", 8)] as [
        UnitKind[],
        UnitKind[],
      ],
    };
    const state = createLaboratory(setup);
    const { width, height } = state.map;
    expect(state.mode).toBe("laboratory");
    expect(state.laboratory).toEqual({ setup });
    expect(state.entities.map((e) => e.kind)).toEqual([
      ...setup.squads[0],
      ...setup.squads[1],
    ]);
    expect(state.map.terrain.every((t) => t === TERRAIN_OPEN)).toBe(true);
    expect(state.map.deposits).toEqual([]);
    for (const owner of [0, 1] as const)
      units(state, owner).forEach((unit, index) => {
        const { tileX, tileY } = laboratorySlot(owner, index, width, height);
        expect(unit).toMatchObject(tileCenter(tileX, tileY));
      });
    units(state, 0).forEach((blue, index) => {
      const red = units(state, 1)[index]!;
      expect(red.x).toBe(width * TILE - blue.x);
      expect(red.y).toBe(height * TILE - blue.y);
    });
    for (const player of state.players) {
      expect(player.credits).toBe(0);
      expect(player.drones).toBe(0);
    }
  });

  it("copies the setup instead of keeping the caller's arrays", () => {
    const setup = { squads: [["soldier"], ["tank"]] as UnitKind[][] };
    const state = createLaboratory(setup);
    setup.squads[0]!.push("tank");
    expect(state.laboratory!.setup.squads[0]).toEqual(["soldier"]);
  });
});

describe("combat laboratory rules", () => {
  it("only accepts movement and attack orders, for each side's own units", () => {
    const state = createLaboratory({ squads: [["soldier"], ["soldier"]] });
    const [blue, red] = state.entities;
    const base = { playerId: 0, tick: state.tick };
    const target = { x: red!.x, y: red!.y };
    const accepted = [
      { type: "attack-move", entityIds: [blue!.id], destination: target },
      { type: "move", entityIds: [blue!.id], destination: target },
      { type: "stop", entityIds: [blue!.id] },
    ];
    for (const command of accepted)
      expect(submitCommand(state, { ...base, ...command }).ok).toBe(true);
    const refused = [
      { type: "build", buildingKind: "turret", tileX: 20, tileY: 20 },
      { type: "place-mine", sentinelId: blue!.id },
      { type: "camouflage", entityIds: [blue!.id] },
      { type: "patrol", entityIds: [blue!.id], destination: target },
    ];
    for (const command of refused)
      expect(submitCommand(state, { ...base, ...command }).ok).toBe(false);
    // The ordinary ownership check still applies.
    expect(
      submitCommand(state, {
        ...base,
        type: "stop",
        entityIds: [red!.id],
      }).ok,
    ).toBe(false);
  });

  it("gives the fight to the side with units left", () => {
    const state = createLaboratory({
      squads: [squad("tank", 2), ["soldier"]],
    });
    playLaboratory(state);
    const result = laboratoryResult(state);
    expect(result.outcome).toBe("blue");
    expect(result.sides).toEqual([
      { cost: 2 * DEFINITIONS.tank.cost, fielded: 2, survivors: 2 },
      { cost: DEFINITIONS.soldier.cost, fielded: 1, survivors: 0 },
    ]);
    expect(result.ticks).toBe(state.tick);
    expect(result.ticks).toBeLessThan(LABORATORY_TICK_LIMIT);
    // A decided fight takes no more orders.
    expect(state.commands).toEqual([]);
  });

  it("is a draw when the tick limit is reached with both squads standing", () => {
    // RPG Soldiers fire only at vehicles and buildings, so neither side can
    // hurt the other.
    const state = createLaboratory({
      squads: [squad("rpg-soldier", 2), squad("rpg-soldier", 2)],
    });
    playLaboratory(state);
    const result = laboratoryResult(state);
    expect(result.outcome).toBe("draw");
    expect(result.ticks).toBe(LABORATORY_TICK_LIMIT);
    expect(result.sides.map((side) => side.survivors)).toEqual([2, 2]);
  });

  it("runs no economy or map events during a fight", () => {
    const state = createLaboratory({
      squads: [squad("rpg-soldier", 1), squad("rpg-soldier", 1)],
    });
    playLaboratory(state);
    expect(state.supplyDrop).toBeNull();
    expect(state.airstrikes).toEqual([]);
    expect(state.entities.every((e) => e.kind === "rpg-soldier")).toBe(true);
    expect(state.players.map((p) => p.credits)).toEqual([0, 0]);
  });

  it("has its policy issue only valid attack-move orders", () => {
    const state = createLaboratory({
      squads: [squad("soldier", 3), squad("tank", 2)],
    });
    const policy = new LaboratoryPolicy();
    for (let tick = 0; tick < 400 && state.outcome === "playing"; tick++) {
      for (const playerId of [0, 1] as const)
        for (const command of policy.commands(state, playerId)) {
          expect(command.type).toBe("attack-move");
          expect(submitCommand(state, command).ok).toBe(true);
        }
      step(state);
    }
  });
});

describe("combat laboratory repeatability", () => {
  it.each([0, 1] as const)(
    "rejects extra allowed units for owner %i",
    (owner) => {
      const state = createLaboratory({
        squads: [squad("soldier", 8), squad("soldier", 8)],
      });
      spawnEntity(state, "tank", owner, tileCenter(10, 10));
      expect(() => restore(serialize(state))).toThrow(
        "Invalid combat laboratory snapshot",
      );
    },
  );

  it.each([0, 1] as const)(
    "rejects impossible surviving composition for owner %i",
    (owner) => {
      const state = createLaboratory({
        squads: [
          ["soldier", "tank"],
          ["soldier", "tank"],
        ],
      });
      state.entities = state.entities.filter(
        (e) => !(e.owner === owner && e.kind === "soldier"),
      );
      spawnEntity(state, "tank", owner, tileCenter(10, 10));
      expect(() => restore(serialize(state))).toThrow(
        "Invalid combat laboratory snapshot",
      );
    },
  );

  it("preserves losses, damage, cooldowns and orders across continuation", () => {
    const state = createLaboratory({
      squads: [squad("soldier", 3), squad("soldier", 3)],
    });
    for (const owner of [0, 1] as const) {
      const [lost, survivor] = units(state, owner);
      lost!.health = 0;
      survivor!.health -= 5;
      survivor!.weapon!.nextAttack = 10;
    }
    playLaboratory(state, 1);
    expect(state.entities).toHaveLength(4);
    expect(
      state.entities.some((e) => (e.weapon?.nextAttack ?? 0) > state.tick),
    ).toBe(true);
    expect(state.entities.some((e) => e.order.type !== "idle")).toBe(true);
    const copy = restore(serialize(state));
    expect(hashState(copy)).toBe(hashState(state));
    playLaboratory(state);
    playLaboratory(copy);
    expect(hashState(copy)).toBe(hashState(state));
  });

  const setup = {
    squads: [
      ["tank", "soldier", "soldier", "grenadier"],
      ["shielded-sentinel", "rpg-soldier", "rpg-soldier", "soldier"],
    ] as [UnitKind[], UnitKind[]],
  };

  it("plays the same setup to the same end every time", () => {
    const first = createLaboratory(setup);
    const second = createLaboratory(setup);
    playLaboratory(first);
    playLaboratory(second);
    expect(first.outcome).not.toBe("playing");
    expect(hashState(second)).toBe(hashState(first));
    expect(laboratoryResult(second)).toEqual(laboratoryResult(first));
  });

  it("continues identically from a snapshot taken mid-fight", () => {
    const state = createLaboratory(setup);
    playLaboratory(state, 150);
    expect(state.outcome).toBe("playing");
    const copy = restore(serialize(state));
    playLaboratory(state);
    playLaboratory(copy);
    expect(hashState(copy)).toBe(hashState(state));
  });

  it.each([
    [
      "an ordinary match with a laboratory setup",
      (s: GameState) => {
        s.mode = undefined;
      },
    ],
    [
      "a laboratory without its setup",
      (s: GameState) => {
        delete s.laboratory;
      },
    ],
    [
      "an invalid setup",
      (s: GameState) => {
        s.laboratory!.setup.squads[1] = squad("soldier", 9);
      },
    ],
    [
      "a building in the arena",
      (s: GameState) => {
        spawnEntity(s, "turret", 0, tileCenter(10, 10));
      },
    ],
    [
      "a unit kind a squad cannot use",
      (s: GameState) => {
        spawnEntity(s, "harvester", 0, tileCenter(10, 10));
      },
    ],
    [
      "a queued order the laboratory refuses",
      (s: GameState) => {
        s.commands.push({
          type: "build",
          playerId: 0,
          tick: s.tick,
          buildingKind: "turret",
          tileX: 10,
          tileY: 10,
        });
      },
    ],
    [
      "a trench",
      (s: GameState) => {
        s.trenches.push({ owner: 0, tileX: 10, tileY: 10 });
      },
    ],
  ])("rejects a snapshot of %s", (_, corrupt) => {
    const state = createLaboratory(setup);
    corrupt(state);
    expect(() => restore(serialize(state))).toThrow();
  });
});

describe("combat laboratory parity with an ordinary match (#629)", () => {
  /**
   * A Tank and a Sentinel standing 3 tiles apart, in range of each other at the same
   * coordinates, once in a laboratory and once in an ordinary match made
   * open and level around them: every tick, both must lose the same health.
   */
  it("resolves the same duel exactly like an ordinary match", () => {
    const lab = createLaboratory({ squads: [["tank"], ["soldier"]] });
    const [tank, soldier] = lab.entities as [Entity, Entity];
    soldier.x = tank.x + 3 * TILE;
    soldier.y = tank.y;

    const match = createGame();
    match.entities = match.entities.filter((e) => e.kind === "headquarters");
    for (const hq of match.entities) hq.health = hq.maxHealth = 1_000_000;
    const cx = Math.floor(tank.x / TILE);
    const cy = Math.floor(tank.y / TILE);
    for (let y = cy - 8; y <= cy + 8; y++)
      for (let x = cx - 8; x <= cx + 12; x++) {
        match.map.terrain[y * match.map.width + x] = TERRAIN_OPEN;
        match.map.elevation![y * match.map.width + x] = 0;
      }
    const twinTank = spawnEntity(match, "tank", 0, { x: tank.x, y: tank.y });
    const twinSoldier = spawnEntity(match, "soldier", 1, {
      x: soldier.x,
      y: soldier.y,
    });
    // As createLaboratory does after placing its squads.
    revealVision(match);
    revealVision(lab);

    const healths = (a: Entity, b: Entity) => [a.health, b.health];
    let fought = false;
    for (let tick = 0; tick < 200 && soldier.health > 0; tick++) {
      step(lab);
      step(match);
      expect(healths(twinTank, twinSoldier)).toEqual(healths(tank, soldier));
      fought ||= soldier.health < DEFINITIONS.soldier.health;
    }
    expect(fought).toBe(true);
  });
});
