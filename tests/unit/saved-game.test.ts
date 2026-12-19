import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  headquarters,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "../../packages/simulation/src";
import {
  BATTLEFIELDS,
  NAVAL_BATTLEFIELD,
  RECON_COST,
  isClearableTerrain,
  tileCenter,
} from "../../packages/content/src";
import type {
  BattlefieldId,
  GameCommand,
  GameMode,
  GameState,
} from "../../packages/shared/src";
import { commandShapeOk } from "../../apps/web/src/saved-command-shape";
import { availableCredits } from "../../packages/simulation/src/commands/available-credits";
import { advance } from "../../packages/testing/src/index";
import {
  MAX_COMMAND_LEAD,
  MAX_CONTROL_GROUP_MEMBERS,
  MAX_PENDING_COMMANDS,
  MAX_SAVE_CHARS,
  SAVE_BEHAVIOR_VERSION,
  SAVE_FORMAT,
  SAVE_KEY,
  canSave,
  clearSave,
  computeRulesFingerprint,
  loadSavedGame,
  parseSavedGame,
  peekSavedGame,
  rulesFingerprint,
  savedBehaviorMatches,
  savedRulesMatch,
  saveGame,
  saveSlotStore,
  simulationRulesSnapshot,
  type SaveStore,
} from "../../apps/web/src/saved-game";
import { saveCheckpoint } from "../../apps/web/src/save-checkpoint";

function memoryStore(initial?: string): SaveStore & { text: string | null } {
  const store = {
    text: initial ?? null,
    getItem: () => store.text,
    setItem: (_key: string, value: string) => {
      store.text = value;
    },
    removeItem: () => {
      store.text = null;
    },
  };
  return store;
}

/** A mid-match state with orders in flight and one still pending. */
function midMatch(): GameState {
  const state = createGame(77);
  advance(state, 400, [1]);
  submitCommand(state, {
    type: "attack-move",
    playerId: 0,
    tick: state.tick,
    entityIds: [3, 4, 5],
    destination: tileCenter(30, 20),
  });
  return state;
}

/** The parts of a snapshot these tests edit. */
interface Draft {
  tick: number;
  nextId: number;
  outcome: string;
  map: {
    width: number;
    terrain: number[];
    elevation: number[];
    vantagePoints: unknown[];
    deposits: { amount: number }[];
  };
  entities: { id: number; x: number; health: number; maxHealth: number }[];
  players: { credits: number }[];
  commands: { tick: number; type?: string }[];
}
interface Envelope {
  rules: string;
  tick: number;
  battlefield: string;
  snapshot: string;
}

/** The slot text for `state` with `edit` applied to its snapshot. */
function tampered(state: GameState, edit: (snapshot: Draft) => void): string {
  const store = memoryStore();
  expect(saveGame(state, store, 1000)).toBe(true);
  const envelope = JSON.parse(store.text!);
  const snapshot = JSON.parse(envelope.snapshot);
  edit(snapshot);
  envelope.snapshot = JSON.stringify(snapshot);
  return JSON.stringify(envelope);
}

/** A game with a genuinely accepted `move` scheduled 50 ticks ahead. */
function withFutureMove(): GameState {
  const state = createGame(77);
  advance(state, 100, [1]);
  const result = submitCommand(state, {
    type: "move",
    playerId: 0,
    tick: state.tick + 50,
    entityIds: [3, 4, 5],
    destination: tileCenter(30, 20),
  });
  expect(result.ok).toBe(true);
  return state;
}

/** The slot text with `edit` applied to that queued move. */
function tamperedMove(edit: (command: Record<string, unknown>) => void) {
  return tampered(withFutureMove(), (snapshot) => {
    const move = snapshot.commands.find((c) => c.type === "move");
    expect(move).toBeDefined();
    edit(move as unknown as Record<string, unknown>);
  });
}

/** One well-formed command of every type the engine accepts. */
const SAMPLES: GameCommand[] = [
  {
    type: "set-ambush",
    playerId: 0,
    tick: 100,
    entityIds: [3],
    center: tileCenter(10, 10),
  },
  { type: "cancel-ambush", playerId: 0, tick: 100, entityIds: [3] },
  {
    type: "build-tunnel",
    playerId: 0,
    tick: 100,
    start: { tileX: 5, tileY: 5 },
    end: { tileX: 9, tileY: 5 },
  },
  {
    type: "enter-tunnel",
    playerId: 0,
    tick: 100,
    entityIds: [3],
    entranceId: 10,
  },
  { type: "place-mine", playerId: 0, tick: 100, sentinelId: 3 },
  { type: "base-blast", playerId: 0, tick: 100, headquartersId: 1 },
  {
    type: "dig-trench",
    playerId: 0,
    tick: 100,
    sentinelId: 3,
    tileX: 5,
    tileY: 5,
  },
  {
    type: "airstrike",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    tileX: 5,
    tileY: 5,
  },
  {
    type: "rearm",
    playerId: 0,
    tick: 100,
    entityIds: [3],
  },
  {
    type: "launch-drone",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    tileX: 5,
    tileY: 5,
  },
  {
    type: "launch-recon",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    route: [
      { tileX: 5, tileY: 5 },
      { tileX: 9, tileY: 7 },
    ],
  },
  {
    type: "move",
    playerId: 0,
    tick: 100,
    entityIds: [3, 4],
    destination: { x: 20000, y: 12000 },
    queued: true,
  },
  {
    type: "attack-move",
    playerId: 0,
    tick: 100,
    entityIds: [3, 4],
    destination: { x: 20000, y: 12000 },
  },
  {
    type: "patrol",
    playerId: 0,
    tick: 100,
    entityIds: [3],
    destination: { x: 20000, y: 12000 },
  },
  { type: "attack", playerId: 0, tick: 100, entityIds: [3], targetId: 7 },
  { type: "escort", playerId: 0, tick: 100, entityIds: [3], targetId: 7 },
  { type: "harvest", playerId: 0, tick: 100, entityIds: [3], depositId: 2 },
  {
    type: "clear-obstacle",
    playerId: 0,
    tick: 100,
    entityIds: [3],
    tileX: 5,
    tileY: 5,
  },
  { type: "return-cargo", playerId: 0, tick: 100, harvesterId: 3 },
  { type: "stop", playerId: 0, tick: 100, entityIds: [3] },
  {
    type: "board-cable-car",
    playerId: 0,
    tick: 100,
    station: 1,
    entityIds: [3],
  },
  { type: "sell", playerId: 0, tick: 100, entityIds: [3] },
  {
    type: "upgrade-unit",
    playerId: 0,
    tick: 100,
    upgrade: "tank-cannon",
    entityIds: [3],
  },
  {
    type: "produce",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    kind: "soldier",
  },
  {
    type: "set-repeat",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    kind: "soldier",
  },
  {
    type: "cancel",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    productionId: 4,
  },
  {
    type: "build",
    playerId: 0,
    tick: 100,
    buildingKind: "turret",
    tileX: 5,
    tileY: 5,
  },
  { type: "cancel-build", playerId: 0, tick: 100, buildingId: 6 },
  { type: "repair", playerId: 0, tick: 100, buildingId: 6 },
  {
    type: "research",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    upgrade: "sentinel-weapons",
  },
  {
    type: "set-rally",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    destination: { x: 20000, y: 12000 },
  },
  {
    type: "clear-rally",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    category: "vehicles",
  },
];
/** Fields the engine lets a command leave out. */
const OPTIONAL_FIELDS = new Set(["queued", "productionId"]);
const COMMON_FIELDS = new Set(["type", "playerId", "tick"]);

/**
 * Every battlefield the game ships, in both playable modes. New entities get a
 * fixed default rally point built for the 72x48 map, which lies outside the
 * smaller ones, so a check written against one map can refuse every save on
 * another. A map added later joins this table automatically.
 */
const BATTLEFIELD_IDS = Object.keys(BATTLEFIELDS) as BattlefieldId[];
const PLAYABLE_MODES: GameMode[] = ["skirmish", "survival"];
const EVERY_MAP_AND_MODE = BATTLEFIELD_IDS.flatMap((id) =>
  (id === NAVAL_BATTLEFIELD ? ["naval" as const] : PLAYABLE_MODES).map(
    (mode) => [id, mode] as const,
  ),
);

describe("saving on every battlefield", () => {
  it("covers the maps that ship", () => {
    expect(BATTLEFIELD_IDS).toEqual(
      expect.arrayContaining([
        "verdant-divide",
        "copper-spring",
        "alpine-spring",
      ]),
    );
  });

  it.each(EVERY_MAP_AND_MODE)(
    "%s (%s): saves and loads a new game with its default rallies",
    (id, mode) => {
      const original = createGame(7, id, mode);
      const store = memoryStore();

      // A new game: every entity still holds its default rally point.
      expect(saveGame(original, store)).toBe(true);
      const fresh = loadSavedGame(store);
      if (!fresh.ok) throw new Error(`${id} ${mode}: ${fresh.reason}`);
      expect(hashState(fresh.state)).toBe(hashState(original));
    },
    60_000,
  );

  it("never replaces a slot that can be continued with one that cannot", () => {
    const store = memoryStore();
    expect(saveGame(createGame(7), store, 1)).toBe(true);
    const good = store.text;
    // A match the loader refuses: health above its maximum.
    const broken = createGame(8);
    broken.entities[0]!.health = broken.entities[0]!.maxHealth + 1;
    expect(parseSavedGame(tampered(createGame(8), () => {})).ok).toBe(true);
    expect(saveGame(broken, store, 2)).toBe(false);
    expect(store.text).toBe(good);
    expect(loadSavedGame(store).ok).toBe(true);
  });
});

describe("saved pending command shapes", () => {
  const state = createGame(77);
  const samples = SAMPLES.map((c) => [c.type, c] as const);
  const copy = (c: GameCommand) => ({ ...c }) as Record<string, unknown>;
  const sample = (type: GameCommand["type"]) =>
    SAMPLES.find((c) => c.type === type)!;

  it("has a sample for every command type", () => {
    expect(new Set(SAMPLES.map((c) => c.type)).size).toBe(SAMPLES.length);
  });

  it.each(samples)("accepts a well-formed %s", (_type, command) => {
    expect(commandShapeOk(state, command)).toBe(true);
  });

  it.each(samples)("refuses a %s with an unexpected field", (_t, command) => {
    expect(commandShapeOk(state, { ...command, extra: 1 })).toBe(false);
  });

  it.each(samples)(
    "refuses a %s that loses a required field",
    (_t, command) => {
      for (const field of Object.keys(command)) {
        if (COMMON_FIELDS.has(field)) continue;
        const broken = copy(command);
        delete broken[field];
        expect(commandShapeOk(state, broken)).toBe(OPTIONAL_FIELDS.has(field));
      }
    },
  );

  it.each(samples)("checks null fields in %s", (_t, command) => {
    for (const field of Object.keys(command)) {
      if (COMMON_FIELDS.has(field)) continue;
      expect(commandShapeOk(state, { ...copy(command), [field]: null })).toBe(
        command.type === "set-repeat" && field === "kind",
      );
    }
  });

  it("takes an optional infantry or vehicles category on set-rally (#544)", () => {
    const set = sample("set-rally");
    for (const category of ["infantry", "vehicles"])
      expect(commandShapeOk(state, { ...set, category })).toBe(true);
    for (const category of ["ships", null, 1])
      expect(commandShapeOk(state, { ...set, category })).toBe(false);
    expect(
      commandShapeOk(state, { ...sample("clear-rally"), category: "air" }),
    ).toBe(false);
  });

  it("checks points against the battlefield, as the engine does", () => {
    const width = state.map.width * 1000;
    const move = (x: unknown, y: unknown) => ({
      ...copy(sample("move")),
      destination: { x, y },
    });
    expect(commandShapeOk(state, move(width - 1, 0))).toBe(true);
    expect(commandShapeOk(state, move(width, 0))).toBe(false);
    expect(commandShapeOk(state, move(-1, 0))).toBe(false);
    expect(commandShapeOk(state, move(1.5, 0))).toBe(false);
    expect(commandShapeOk(state, move("5", 0))).toBe(false);
    expect(commandShapeOk(state, move(undefined, 0))).toBe(false);
  });

  it("checks unit lists, kinds and unknown types", () => {
    const stop = (entityIds: unknown) => ({
      ...copy(sample("stop")),
      entityIds,
    });
    const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    expect(commandShapeOk(state, stop([]))).toBe(false);
    expect(commandShapeOk(state, stop("3"))).toBe(false);
    expect(commandShapeOk(state, stop([3, "4"]))).toBe(false);
    expect(commandShapeOk(state, stop([0]))).toBe(false);
    expect(commandShapeOk(state, stop(ids(200)))).toBe(true);
    expect(commandShapeOk(state, stop(ids(201)))).toBe(false);
    const produce = (kind: unknown) => ({ ...copy(sample("produce")), kind });
    expect(commandShapeOk(state, produce("dragon"))).toBe(false);
    expect(
      commandShapeOk(state, { ...copy(sample("stop")), type: "teleport" }),
    ).toBe(false);
    expect(commandShapeOk(state, [])).toBe(false);
    expect(commandShapeOk(state, null)).toBe(false);
    expect(commandShapeOk(state, "move")).toBe(false);
  });

  it("keeps unit upgrades and headquarters research apart", () => {
    const as = (type: GameCommand["type"], upgrade: string) => ({
      ...copy(sample(type)),
      upgrade,
    });
    expect(commandShapeOk(state, as("upgrade-unit", "sentinel-weapons"))).toBe(
      false,
    );
    expect(commandShapeOk(state, as("research", "tank-cannon"))).toBe(false);
  });
});

describe("saved game round trip", () => {
  it("keeps pending repeat on and off commands when continuing a match", () => {
    const state = createGame(77);
    const command = {
      type: "set-repeat",
      headquartersId: headquarters(state, 0)!.id,
      playerId: 0,
    } as const;
    expect(
      submitCommand(state, { ...command, kind: "soldier", tick: 2 }).ok,
    ).toBe(true);
    expect(submitCommand(state, { ...command, kind: null, tick: 4 }).ok).toBe(
      true,
    );
    const store = memoryStore();
    expect(saveGame(state, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.state.commands).toEqual(state.commands);
    advance(loaded.state, 3);
    expect(headquarters(loaded.state, 0)?.repeat).toBe("soldier");
    advance(loaded.state, 2);
    expect(headquarters(loaded.state, 0)?.repeat).toBeUndefined();
    advance(state, 5);
    expect(hashState(loaded.state)).toBe(hashState(state));
  });

  it("continues a scheduled move to the same place as an uninterrupted match", () => {
    const original = withFutureMove();
    const store = memoryStore();
    expect(saveGame(original, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.state.commands).toEqual(original.commands);
    const start = original.entities.find((e) => e.id === 3)!;
    const before = { x: start.x, y: start.y };
    advance(original, 200, [1]);
    advance(loaded.state, 200, [1]);
    const after = original.entities.find((e) => e.id === 3)!;
    // The order ran in both games, and they stayed identical.
    expect([after.x, after.y]).not.toEqual([before.x, before.y]);
    expect(hashState(loaded.state)).toBe(hashState(original));
  });

  it("continues a unit upgrade order that was still queued", () => {
    const original = createGame(77);
    const tank = spawnEntity(original, "tank", 0, tileCenter(10, 10));
    expect(
      submitCommand(original, {
        type: "upgrade-unit",
        playerId: 0,
        tick: original.tick,
        upgrade: "tank-cannon",
        entityIds: [tank.id],
      }).ok,
    ).toBe(true);
    const store = memoryStore();
    expect(saveGame(original, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    advance(original, 5);
    advance(loaded.state, 5);
    expect(
      loaded.state.entities.find((e) => e.id === tank.id)?.upgradeReadyTick,
    ).toBeDefined();
    expect(hashState(loaded.state)).toBe(hashState(original));
  });

  it("resumes a Survival match from its wave progress", () => {
    const state = createGame(5, "verdant-divide", "survival");
    advance(state, 1500, [1]);
    const store = memoryStore();
    expect(saveGame(state, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.saved.mode).toBe("survival");
    expect(serialize(loaded.state)).toBe(serialize(state));
  });

  /** An order the engine accepts now but runs `lead` ticks later. */
  function scheduleSoldier(state: GameState, lead: number) {
    const hq = state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    return submitCommand(state, {
      type: "produce",
      playerId: 0,
      tick: state.tick + lead,
      headquartersId: hq.id,
      kind: "soldier",
    });
  }

  it("continues a legal order that was scheduled for a later tick", () => {
    const original = createGame(77);
    advance(original, 100, [1]);
    expect(scheduleSoldier(original, 50).ok).toBe(true);
    const creditsBefore = original.players[0]!.credits;
    const store = memoryStore();
    expect(saveGame(original, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.state.commands).toEqual(original.commands);
    expect(hashState(loaded.state)).toBe(hashState(original));

    // Past the scheduled tick the order has run in both games.
    advance(original, 120, [1]);
    advance(loaded.state, 120, [1]);
    const queued = (s: GameState) =>
      s.entities.find((e) => e.owner === 0 && e.kind === "headquarters")!.queue;
    expect(queued(original).length).toBeGreaterThan(0);
    expect(original.players[0]!.credits).not.toBe(creditsBefore);
    expect(queued(loaded.state)).toEqual(queued(original));
    expect(loaded.state.players[0]!.credits).toBe(original.players[0]!.credits);
    expect(hashState(loaded.state)).toBe(hashState(original));
  });

  it("loads an order scheduled at the far edge of the window", () => {
    const state = createGame(77);
    expect(scheduleSoldier(state, MAX_COMMAND_LEAD).ok).toBe(true);
    const store = memoryStore();
    expect(saveGame(state, store)).toBe(true);
    expect(loadSavedGame(store).ok).toBe(true);
  });

  it("matches the engine's window: the edge is accepted, one past it is not", () => {
    // Keeps MAX_COMMAND_LEAD in step with validateCommand.
    const state = createGame(77);
    advance(state, 5, [1]);
    expect(scheduleSoldier(state, MAX_COMMAND_LEAD).ok).toBe(true);
    expect(scheduleSoldier(state, MAX_COMMAND_LEAD + 1).ok).toBe(false);
    expect(scheduleSoldier(state, -1).ok).toBe(false);
  });

  it("keeps the opponent difficulty across a save", () => {
    const state = createGame(12, "verdant-divide", "skirmish", "hard");
    const store = memoryStore();
    expect(saveGame(state, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.state.difficulty).toBe("hard");
    expect(hashState(loaded.state)).toBe(hashState(state));
  });

  it("resumes a generated random map from its seed", () => {
    const state = createGame(424242, "random");
    advance(state, 300, [1]);
    const store = memoryStore();
    expect(saveGame(state, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.saved.battlefield).toBe("random");
    expect(serialize(loaded.state)).toBe(serialize(state));
  });

  it.each(["verdant-divide", "random"] as const)(
    "keeps a salvage pile from a destroyed loaded Harvester on %s (#136)",
    (battlefield) => {
      const state = createGame(424242, battlefield);
      advance(state, 100, [1]);
      const harvester = state.entities.find(
        (e) => e.owner === 0 && e.kind === "harvester",
      )!;
      // Its load and the load's value together: with straight routes (#288)
      // it has already mined by now, and a value left over from a larger
      // load would make an impossible salvage pile.
      harvester.cargo = 40;
      harvester.cargoValue = 40;
      harvester.health = 0;
      step(state);
      expect(state.map.deposits.filter((d) => d.salvage)).toHaveLength(1);

      // Without its salvage mark the same deposit is an extra crystal field,
      // which no fresh map has, so that slot is refused.
      const unmarked = tampered(state, (snapshot) => {
        for (const deposit of snapshot.map.deposits)
          delete (deposit as Record<string, unknown>).salvage;
      });
      expect(parseSavedGame(unmarked).ok).toBe(false);

      const store = memoryStore();
      expect(saveGame(state, store)).toBe(true);
      const loaded = loadSavedGame(store);
      if (!loaded.ok) throw new Error(loaded.reason);
      expect(serialize(loaded.state)).toBe(serialize(state));
      advance(state, 200, [1]);
      advance(loaded.state, 200, [1]);
      expect(hashState(loaded.state)).toBe(hashState(state));
    },
  );

  it("accepts a battlefield where a Bulldozer has cleared an obstacle", () => {
    const state = createGame(77);
    const tile = state.map.terrain.findIndex((t) => isClearableTerrain(t));
    expect(tile).toBeGreaterThanOrEqual(0);
    // What systems/clearing.ts does when the work finishes.
    state.map.terrain[tile] = 0;
    advance(state, 50, [1]);
    const store = memoryStore();
    expect(saveGame(state, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.state.map.terrain[tile]).toBe(0);
  });

  it("describes the slot for the menu without restoring it", () => {
    const store = memoryStore();
    saveGame(midMatch(), store, 4242);
    expect(peekSavedGame(store)).toEqual({
      battlefield: "verdant-divide",
      mode: "skirmish",
      tick: 400,
      savedAt: 4242,
      difficulty: "normal",
    });
    clearSave(store);
    expect(peekSavedGame(store)).toBeNull();
  });

  it("reads the saved match's difficulty for the menu (#572)", () => {
    const store = memoryStore();
    saveGame(createGame(77, "verdant-divide", "survival", "hard"), store, 4242);
    expect(peekSavedGame(store)).toMatchObject({
      mode: "survival",
      difficulty: "hard",
    });

    // A snapshot from before difficulty existed restores as Normal, so the
    // menu says Normal too.
    const slot = JSON.parse(store.text!) as { snapshot: string };
    const old = JSON.parse(slot.snapshot) as Record<string, unknown>;
    delete old.difficulty;
    const legacy = memoryStore(
      JSON.stringify({ ...slot, snapshot: JSON.stringify(old) }),
    );
    expect(peekSavedGame(legacy)?.difficulty).toBe("normal");

    // A damaged snapshot still offers Continue, without guessing a
    // difficulty; continuing then reports the damage as before.
    const damaged = memoryStore(
      JSON.stringify({ ...slot, snapshot: "{not json" }),
    );
    expect(peekSavedGame(damaged)).toMatchObject({ mode: "survival" });
    expect(peekSavedGame(damaged)?.difficulty).toBeUndefined();
    expect(loadSavedGame(damaged).ok).toBe(false);
  });

  it("admits the pre-capability rules only on the matching migrated roster", () => {
    expect(savedRulesMatch("0a9d0c0c", "413a7097")).toBe(true);
    expect(savedRulesMatch("0a9d0c0c", "00000000")).toBe(false);
    expect(savedRulesMatch("00000000", "413a7097")).toBe(false);
    expect(savedRulesMatch("413a7097", "0a9d0c0c")).toBe(false);
  });

  it("identifies the rules with a stable fingerprint", () => {
    expect(rulesFingerprint()).toMatch(/^[0-9a-f]{8}$/);
    expect(rulesFingerprint()).toBe(rulesFingerprint());
  });

  it("changes the rules fingerprint when economy or gameplay rule constants change", () => {
    const base = simulationRulesSnapshot();
    expect(computeRulesFingerprint(base)).toBe(rulesFingerprint());
    expect(computeRulesFingerprint({ ...base, populationLimit: 999 })).not.toBe(
      rulesFingerprint(),
    );
    expect(computeRulesFingerprint({ ...base, harvestAmount: 99 })).not.toBe(
      rulesFingerprint(),
    );
  });
});

describe("saving", () => {
  it("keeps the previous slot when the browser refuses the write", () => {
    const store = memoryStore();
    saveGame(midMatch(), store, 1);
    const before = store.text;
    const full: SaveStore = {
      getItem: store.getItem,
      removeItem: store.removeItem,
      setItem: () => {
        throw new DOMException("quota", "QuotaExceededError");
      },
    };
    expect(saveGame(createGame(9), full, 2)).toBe(false);
    expect(store.text).toBe(before);
  });

  it("fails without storage, for a finished match and for a tutorial run", () => {
    const state = createGame(1);
    expect(saveGame(state, undefined)).toBe(false);
    const done = createGame(1);
    done.outcome = "blue";
    expect(saveGame(done, memoryStore())).toBe(false);
    expect(canSave(done, false)).toBe(false);
    expect(canSave(state, true)).toBe(false);
    expect(canSave(state, false)).toBe(true);
  });
});

describe("loading refuses what it cannot trust", () => {
  const state = midMatch();
  const rejected: [string, string | null][] = [
    ["an empty slot", null],
    ["text that is not JSON", "{nope"],
    ["JSON that is not a record", "42"],
    ["a record from another format", JSON.stringify({ format: 99 })],
    ["a truncated record", memoryStoreText().slice(0, 200)],
    ["a slot over the size limit", "x".repeat(MAX_SAVE_CHARS + 1)],
    [
      "a record made under other rules",
      editEnvelope((e) => (e.rules = "00000000")),
    ],
    [
      "a record whose tick does not match its snapshot",
      editEnvelope((e) => (e.tick = e.tick + 1)),
    ],
    [
      "a record naming another battlefield",
      editEnvelope((e) => (e.battlefield = "copper-spring")),
    ],
    [
      "a record with a snapshot that is not JSON",
      editEnvelope((e) => (e.snapshot = "{")),
    ],
    [
      "edited terrain",
      tampered(state, (s) => {
        s.map.terrain[0] = s.map.terrain[0] === 0 ? 1 : 0;
      }),
    ],
    [
      "a tile opened that no Bulldozer can clear",
      tampered(state, (s) => {
        const fresh = createGame(77).map.terrain;
        const wall = fresh.findIndex((t) => t !== 0 && !isClearableTerrain(t));
        expect(wall).toBeGreaterThanOrEqual(0);
        s.map.terrain[wall] = 0;
      }),
    ],
    [
      "an obstacle added where the map is open",
      tampered(state, (s) => {
        const open = createGame(77).map.terrain.findIndex((t) => t === 0);
        s.map.terrain[open] = 1;
      }),
    ],
    [
      "edited elevation",
      tampered(state, (s) => {
        s.map.elevation[0] = s.map.elevation[0] === 1 ? 0 : 1;
      }),
    ],
    [
      "an added vantage point",
      tampered(state, (s) => {
        s.map.vantagePoints.push({
          id: 9999,
          name: "Fake",
          x: 5500,
          y: 5500,
          tileX: 5,
          tileY: 5,
          radius: 1500,
        });
      }),
    ],
    [
      "a unit outside the map",
      tampered(state, (s) => {
        s.entities[2]!.x = s.map.width * 1000 + 5;
      }),
    ],
    [
      "a duplicated entity id",
      tampered(state, (s) => {
        s.entities[1]!.id = s.entities[0]!.id;
      }),
    ],
    [
      "an id the counter has not issued",
      tampered(state, (s) => {
        s.nextId = 3;
      }),
    ],
    [
      "a crystal deposit holding more than it started with",
      tampered(state, (s) => {
        s.map.deposits[0]!.amount = 1_000_000_000;
      }),
    ],
    [
      "negative credits",
      tampered(state, (s) => {
        s.players[0]!.credits = -5;
      }),
    ],
    [
      "health above maximum",
      tampered(state, (s) => {
        const unit = s.entities[2]!;
        unit.health = unit.maxHealth + 1;
      }),
    ],
    [
      "an accepted move whose destination became null",
      tamperedMove((c) => (c.destination = null)),
    ],
    [
      "an accepted move whose destination is gone",
      tamperedMove((c) => delete c.destination),
    ],
    [
      "an accepted move to a fractional point",
      tamperedMove((c) => (c.destination = { x: 1500.5, y: 2500 })),
    ],
    [
      "an accepted move to a point outside the battlefield",
      tamperedMove((c) => (c.destination = { x: 99_999_999, y: 0 })),
    ],
    ["an accepted move with no units", tamperedMove((c) => (c.entityIds = []))],
    [
      "an accepted move whose unit list is not a list",
      tamperedMove((c) => (c.entityIds = "3")),
    ],
    [
      "an accepted move with a non-boolean queued flag",
      tamperedMove((c) => (c.queued = "yes")),
    ],
    [
      "an accepted move with a field it should not have",
      tamperedMove((c) => (c.surprise = 1)),
    ],
    [
      "a pending command of a type the game does not have",
      tamperedMove((c) => (c.type = "teleport")),
    ],
    [
      "a pending command scheduled beyond the engine's window",
      tampered(state, (s) => {
        s.commands[0]!.tick = s.tick + MAX_COMMAND_LEAD + 1;
      }),
    ],
    [
      "a pending command already in the past",
      tampered(state, (s) => {
        s.commands[0]!.tick = s.tick - 1;
      }),
    ],
    [
      "a pending command with a fractional tick",
      tampered(state, (s) => {
        s.commands[0]!.tick = s.tick + 0.5;
      }),
    ],
    [
      "a pending command with no type",
      tampered(state, (s) => {
        delete s.commands[0]!.type;
      }),
    ],
    [
      "more pending commands than the engine allows",
      tampered(state, (s) => {
        s.commands = Array.from({ length: MAX_PENDING_COMMANDS + 1 }, () =>
          structuredClone(s.commands[0]!),
        );
      }),
    ],
    [
      "a match that has already ended",
      tampered(state, (s) => {
        s.outcome = "blue";
      }),
    ],
  ];

  function memoryStoreText(): string {
    const store = memoryStore();
    saveGame(state, store, 1);
    return store.text!;
  }
  function editEnvelope(edit: (envelope: Envelope) => void): string {
    const envelope = JSON.parse(memoryStoreText());
    edit(envelope);
    return JSON.stringify(envelope);
  }

  it.each(rejected)("%s", (_name, text) => {
    const result = parseSavedGame(text);
    expect(result.ok).toBe(false);
  });

  it("leaves the stored slot untouched when it refuses", () => {
    const store = memoryStore("{nope");
    const result = loadSavedGame(store);
    expect(result.ok).toBe(false);
    expect(store.text).toBe("{nope");
  });

  it("reports unavailable storage as a refusal, not a crash", () => {
    const broken: SaveStore = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {},
      removeItem: () => {},
    };
    expect(loadSavedGame(broken).ok).toBe(false);
    expect(peekSavedGame(broken)).toBeNull();
  });

  it("accepts the untouched record (control)", () => {
    expect(parseSavedGame(memoryStoreText()).ok).toBe(true);
    expect(SAVE_FORMAT).toBe(1);
    expect(SAVE_BEHAVIOR_VERSION).toBe(4);
    expect(SAVE_KEY).toBe("bac-saved-game");
  });
});

describe("behavior versioning (#850)", () => {
  it("writes SAVE_BEHAVIOR_VERSION and compares revisions explicitly", () => {
    expect(savedBehaviorMatches(SAVE_BEHAVIOR_VERSION)).toBe(true);
    expect(savedBehaviorMatches(SAVE_BEHAVIOR_VERSION + 1)).toBe(false);
    expect(savedBehaviorMatches(0)).toBe(false);
    expect(savedBehaviorMatches(undefined)).toBe(false);

    const store = memoryStore();
    expect(saveGame(midMatch(), store, 100)).toBe(true);
    const parsed = JSON.parse(store.text!) as Record<string, unknown>;
    expect(parsed.behaviorVersion).toBe(SAVE_BEHAVIOR_VERSION);

    const loaded = loadSavedGame(store);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.saved.behaviorVersion).toBe(SAVE_BEHAVIOR_VERSION);
  });

  it("refuses an unversioned prior envelope with a version explanation and retains stored data", () => {
    const store = memoryStore();
    expect(saveGame(midMatch(), store, 100)).toBe(true);
    const prior = JSON.parse(store.text!) as Record<string, unknown>;
    delete prior.behaviorVersion;
    const rawPrior = JSON.stringify(prior);
    store.text = rawPrior;

    const result = loadSavedGame(store);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected unversioned prior save refusal");
    expect(result.reason).toContain("version");
    expect(result.reason).not.toContain("damaged");
    expect(result.reason).not.toContain("different game rules");
    expect(store.text).toBe(rawPrior);
  });

  it("refuses a behavior-only revision mismatch with a version explanation and retains stored data", () => {
    const store = memoryStore();
    expect(saveGame(midMatch(), store, 100)).toBe(true);
    const original = store.text!;

    // Simulate bumping SAVE_BEHAVIOR_VERSION after a deterministic behavior change.
    const bumped = parseSavedGame(original, SAVE_BEHAVIOR_VERSION + 1);
    expect(bumped).toEqual({
      ok: false,
      reason: expect.stringContaining("version"),
    });
    if (bumped.ok) throw new Error("Expected bumped revision refusal");
    expect(bumped.reason).not.toContain("damaged");

    for (const version of [0, 1, 2, SAVE_BEHAVIOR_VERSION + 1]) {
      const envelope = JSON.parse(original) as Record<string, unknown>;
      envelope.behaviorVersion = version;
      const text = JSON.stringify(envelope);
      store.text = text;
      const loaded = loadSavedGame(store);
      expect(loaded).toEqual({
        ok: false,
        reason:
          "The saved game was made with a different version of the game engine.",
      });
      expect(store.text).toBe(text);
    }
  });

  it("continues version-2 browser saves during a retaliation chase and its exact return", () => {
    const state = createGame(1);
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    state.explored.forEach((tiles) => tiles.fill(1));
    const post = { x: 15477, y: 10517 };
    const unit = spawnEntity(state, "soldier", 0, post);
    const enemy = spawnEntity(state, "soldier", 1, {
      x: post.x + 4000,
      y: post.y,
    });
    unit.lastAttackerId = enemy.id;
    unit.lastAttackedTick = state.tick;

    const roundTrip = (source: GameState) => {
      const store = memoryStore();
      expect(saveGame(source, store, 100)).toBe(true);
      const loaded = loadSavedGame(store);
      if (!loaded.ok) throw new Error(loaded.reason);
      expect(loaded.saved.behaviorVersion).toBe(SAVE_BEHAVIOR_VERSION);
      expect(hashState(loaded.state)).toBe(hashState(source));
      return loaded.state;
    };

    advance(state, 20);
    expect(unit.x).toBeGreaterThan(post.x);
    expect(unit.retaliationPost).toEqual(post);
    const chased = roundTrip(state);
    enemy.health = 0;
    chased.entities.find((e) => e.id === enemy.id)!.health = 0;
    advance(state, 3);
    advance(chased, 3);
    expect(hashState(chased)).toBe(hashState(state));
    expect(unit.retaliationPost).toEqual({ ...post, returnTicks: 3 });

    const returning = roundTrip(chased);
    advance(returning, 40);
    advance(state, 40);
    expect(hashState(returning)).toBe(hashState(state));
    expect(unit).toMatchObject(post);
    expect(unit.retaliationPost).toBeUndefined();
  });

  it.each(["1", null, -1, 1.5])(
    "rejects malformed non-integer behaviorVersion %j as damaged",
    (badVersion) => {
      const store = memoryStore();
      expect(saveGame(midMatch(), store, 100)).toBe(true);
      const envelope = JSON.parse(store.text!) as Record<string, unknown>;
      envelope.behaviorVersion = badVersion;
      expect(parseSavedGame(JSON.stringify(envelope))).toEqual({
        ok: false,
        reason: "The saved game is damaged.",
      });
    },
  );
});

describe("saved Ambush commands", () => {
  function pending(owner: 0 | 1, cancel: boolean) {
    const state = createGame(353);
    const unit = state.entities.find(
      (entity) => entity.owner === owner && entity.kind === "soldier",
    )!;
    const center = { x: unit.x, y: unit.y };
    if (cancel) {
      expect(
        submitCommand(state, {
          type: "set-ambush",
          playerId: owner,
          tick: state.tick,
          entityIds: [unit.id],
          center,
        }).ok,
      ).toBe(true);
      step(state);
    }
    const command: GameCommand = cancel
      ? {
          type: "cancel-ambush",
          playerId: owner,
          tick: state.tick + 10,
          entityIds: [unit.id],
        }
      : {
          type: "set-ambush",
          playerId: owner,
          tick: state.tick + 10,
          entityIds: [unit.id],
          center,
        };
    expect(submitCommand(state, command).ok).toBe(true);
    return { state, unit, command };
  }

  it.each([0, 1] as const)(
    "continues player %i's future arm and cancel deterministically",
    (owner) => {
      for (const cancel of [false, true]) {
        const { state } = pending(owner, cancel);
        const store = memoryStore();
        expect(saveGame(state, store)).toBe(true);
        const loaded = loadSavedGame(store);
        expect(loaded.ok).toBe(true);
        if (!loaded.ok) throw new Error(loaded.reason);
        expect(hashState(loaded.state)).toBe(hashState(state));
        for (let tick = 0; tick < 20; tick++) {
          step(state);
          step(loaded.state);
          expect(hashState(loaded.state)).toBe(hashState(state));
        }
        const units = loaded.state.entities.filter(
          (entity) => entity.owner === owner && entity.kind === "soldier",
        );
        expect(units.some((entity) => entity.ambush)).toBe(!cancel);
      }
    },
  );

  it("keeps an accepted pending order after its source dies, with execution rechecking legality", () => {
    const { state, unit } = pending(0, false);
    state.entities = state.entities.filter((entity) => entity.id !== unit.id);
    const store = memoryStore();
    expect(saveGame(state, store)).toBe(true);
    const loaded = loadSavedGame(store);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) throw new Error(loaded.reason);
    for (let tick = 0; tick < 20; tick++) {
      step(state);
      step(loaded.state);
    }
    expect(hashState(loaded.state)).toBe(hashState(state));
    expect(loaded.state.entities.some((entity) => entity.ambush)).toBe(false);
  });

  it.each([
    null,
    { x: -1, y: 0 },
    { x: 1000.5, y: 1000 },
    { x: 1000, y: 1000, extra: true },
  ])("refuses a malformed pending center %j", (center) => {
    const { state } = pending(0, false);
    const text = tampered(state, (snapshot) => {
      const command = snapshot.commands.find(
        (command) => command.type === "set-ambush",
      )!;
      Object.assign(command, { center });
    });
    expect(parseSavedGame(text).ok).toBe(false);
  });

  it.each([[], [0], [1.5], null])(
    "refuses malformed pending cancel ids %j",
    (entityIds) => {
      const { state } = pending(0, true);
      const text = tampered(state, (snapshot) => {
        const command = snapshot.commands.find(
          (command) => command.type === "cancel-ambush",
        )!;
        Object.assign(command, { entityIds });
      });
      expect(parseSavedGame(text).ok).toBe(false);
    },
  );
});

describe("saved recon drone orders (#370)", () => {
  const state = createGame(77);
  const recon = (route: unknown) => ({
    type: "launch-recon",
    playerId: 0,
    tick: 100,
    headquartersId: 1,
    route,
  });
  const tile = (tileX: unknown, tileY: unknown) => ({ tileX, tileY });

  it("accepts two to four tiles on the battlefield", () => {
    const { width, height } = state.map;
    const corner = tile(width - 1, height - 1);
    expect(commandShapeOk(state, recon([tile(0, 0), corner]))).toBe(true);
    expect(
      commandShapeOk(
        state,
        recon([tile(1, 1), tile(2, 2), tile(3, 3), corner]),
      ),
    ).toBe(true);
  });

  it("refuses a malformed route", () => {
    const { width, height } = state.map;
    const ok = tile(4, 4);
    const refused: [string, unknown][] = [
      ["one waypoint", [ok]],
      ["five waypoints", [ok, ok, ok, ok, ok]],
      ["no waypoints", []],
      ["a route that is not a list", "4,4"],
      ["a null waypoint", [ok, null]],
      ["a list as a waypoint", [ok, [4, 4]]],
      ["a fractional tile", [ok, tile(4.5, 4)]],
      ["a negative tile", [ok, tile(-1, 4)]],
      ["a tile past the right edge", [ok, tile(width, 4)]],
      ["a tile past the bottom edge", [ok, tile(4, height)]],
      ["a tile given as text", [ok, tile("4", 4)]],
      ["a missing coordinate", [ok, { tileX: 4 }]],
      ["an extra field on a waypoint", [ok, { ...ok, altitude: 3 }]],
    ];
    for (const [name, route] of refused)
      expect(commandShapeOk(state, recon(route)), name).toBe(false);
  });

  /** A game where both sides have a legal recon launch scheduled ahead. */
  function withFutureRecons(lead: number): GameState {
    const game = createGame(77);
    advance(game, 100, []);
    for (const playerId of [0, 1] as const) {
      const hq = game.entities.find(
        (e) => e.owner === playerId && e.kind === "headquarters",
      )!;
      const hx = Math.floor(hq.x / 1000),
        hy = Math.floor(hq.y / 1000);
      const step = playerId === 0 ? 4 : -4;
      const result = submitCommand(game, {
        type: "launch-recon",
        playerId,
        tick: game.tick + lead,
        headquartersId: hq.id,
        route: [
          { tileX: hx + step, tileY: hy },
          { tileX: hx + 2 * step, tileY: hy },
        ],
      });
      expect(result.ok, `player ${playerId}`).toBe(true);
    }
    return game;
  }

  it("continues pending launches for both sides exactly like an uninterrupted match", () => {
    const original = withFutureRecons(60);
    expect(
      original.commands.filter((c) => c.type === "launch-recon"),
    ).toHaveLength(2);
    const store = memoryStore();
    expect(saveGame(original, store)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.state.commands).toEqual(original.commands);
    expect(hashState(loaded.state)).toBe(hashState(original));

    // The launch cost stays reserved while it waits, in both games.
    for (const owner of [0, 1] as const) {
      const credits = original.players[owner]!.credits;
      expect(availableCredits(original, owner)).toBe(credits - RECON_COST);
      expect(availableCredits(loaded.state, owner)).toBe(
        availableCredits(original, owner),
      );
    }
    // A second drone is refused in both while the first is still queued.
    const second = (game: GameState) => {
      const hq = game.entities.find(
        (e) => e.owner === 0 && e.kind === "headquarters",
      )!;
      return submitCommand(game, {
        type: "launch-recon",
        playerId: 0,
        tick: game.tick,
        headquartersId: hq.id,
        route: [
          { tileX: 5, tileY: 5 },
          { tileX: 6, tileY: 6 },
        ],
      }).ok;
    };
    expect(second(structuredClone(original))).toBe(false);
    expect(second(structuredClone(loaded.state))).toBe(false);

    // Past the launch tick both drones fly, charged once, in both games.
    const creditsBefore = original.players.map((p) => p.credits);
    advance(original, 90, []);
    advance(loaded.state, 90, []);
    expect(original.recons.map((r) => r.owner).sort()).toEqual([0, 1]);
    expect(loaded.state.recons).toEqual(original.recons);
    for (const owner of [0, 1] as const)
      expect(original.players[owner]!.credits).toBeLessThanOrEqual(
        creditsBefore[owner]! - RECON_COST + 100,
      );
    expect(loaded.state.players.map((p) => p.credits)).toEqual(
      original.players.map((p) => p.credits),
    );
    expect(hashState(loaded.state)).toBe(hashState(original));

    // And they stay identical through the flights and after them.
    advance(original, 400, []);
    advance(loaded.state, 400, []);
    expect(hashState(loaded.state)).toBe(hashState(original));
  });

  it("refuses a saved pending launch whose route was edited", () => {
    const edits: [string, (route: Record<string, unknown>[]) => unknown][] = [
      ["cut to one waypoint", (r) => r.slice(0, 1)],
      ["moved off the map", (r) => [r[0], { tileX: 9999, tileY: 1 }]],
      ["given an extra field", (r) => [r[0], { ...r[1], z: 1 }]],
    ];
    for (const [name, edit] of edits) {
      const text = tampered(withFutureRecons(60), (snapshot) => {
        const command = snapshot.commands.find(
          (c) => c.type === "launch-recon",
        ) as unknown as { route: Record<string, unknown>[] };
        expect(command).toBeDefined();
        command.route = edit(command.route) as Record<string, unknown>[];
      });
      const result = parseSavedGame(text);
      expect(result.ok, name).toBe(false);
    }
  });
});

describe("saved control-group metadata (#852)", () => {
  function memorySlots(): SaveStore {
    const map = new Map<string, string>();
    return {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    };
  }

  it("persists control groups independently per save slot without altering GameState", () => {
    const state = midMatch();
    const blue = state.entities.filter((e) => e.owner === 0).map((e) => e.id);
    const [hq, u1, u2] = blue as [number, number, number];
    const sharedStorage = memorySlots();

    expect(
      saveGame(state, saveSlotStore(1, sharedStorage), 100, {
        1: [u1, u1, u2],
        2: [u1, hq],
      }),
    ).toBe(true);
    expect(
      saveGame(state, saveSlotStore(2, sharedStorage), 200, {
        3: [hq],
      }),
    ).toBe(true);

    const slot1 = loadSavedGame(saveSlotStore(1, sharedStorage));
    const slot2 = loadSavedGame(saveSlotStore(2, sharedStorage));
    if (!slot1.ok) throw new Error(slot1.reason);
    if (!slot2.ok) throw new Error(slot2.reason);

    expect(slot1.saved.controlGroups).toEqual({
      1: [u1, u2],
      2: [u1, hq],
    });
    expect(slot2.saved.controlGroups).toEqual({ 3: [hq] });
    expect(hashState(slot1.state)).toBe(hashState(state));
    expect(serialize(slot1.state)).toBe(serialize(state));

    const checkpointStore = memorySlots();
    const checkpoint = saveCheckpoint(state, false, checkpointStore, 300, {
      4: [u2],
    });
    expect(checkpoint.ok).toBe(true);
    const loadedCheckpoint = loadSavedGame(checkpointStore);
    if (!loadedCheckpoint.ok) throw new Error(loadedCheckpoint.reason);
    expect(loadedCheckpoint.saved.controlGroups).toEqual({ 4: [u2] });
  });

  it("keeps older saves without controlGroups loadable and omits empty metadata", () => {
    const state = midMatch();
    const store = memoryStore();
    expect(saveGame(state, store, 100)).toBe(true);
    const envelope = JSON.parse(store.text!) as Record<string, unknown>;
    expect(envelope.controlGroups).toBeUndefined();
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.saved.controlGroups).toBeUndefined();
  });

  it("filters non-positive integers inside slots and rejects malformed or oversized controlGroups", () => {
    const state = midMatch();
    const u1 = state.entities.find((e) => e.owner === 0)!.id;
    const baseStore = memoryStore();
    expect(saveGame(state, baseStore, 100)).toBe(true);
    const withGroups = (value: unknown) => {
      const envelope = JSON.parse(baseStore.text!) as Record<string, unknown>;
      envelope.controlGroups = value;
      return JSON.stringify(envelope);
    };

    // Valid slot envelope with bad numeric/non-int entries drops those entries safely.
    const filtered = parseSavedGame(
      withGroups({ 1: [u1, -1, 0, 1.5, "bad", 99999, u1] }),
    );
    if (!filtered.ok) throw new Error(filtered.reason);
    expect(filtered.saved.controlGroups).toEqual({ 1: [u1, 99999] });

    const limit = Math.max(MAX_CONTROL_GROUP_MEMBERS, state.entities.length);
    const invalidPayloads: [string, unknown][] = [
      ["string payload", "1"],
      ["null payload", null],
      ["array payload", [u1]],
      ["slot key 0", { 0: [u1] }],
      ["slot key 10", { 10: [u1] }],
      ["non-numeric slot key", { extra: [u1] }],
      ["non-array slot value", { 1: u1 }],
      ["oversized slot array", { 1: Array(limit + 1).fill(u1) }],
    ];
    for (const [label, payload] of invalidPayloads) {
      const result = parseSavedGame(withGroups(payload));
      expect(result.ok, label).toBe(false);
    }
  });
});
