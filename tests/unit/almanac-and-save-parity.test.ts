import { describe, expect, it } from "vitest";
import {
  BATTLEFIELDS,
  DEFINITIONS,
  FOOTPRINT,
  HARVEST_CAPACITY,
  OBSTACLE_CLEAR_TICKS,
  REPAIR_STATIONS,
  SCAN_COST,
  SCAN_TICKS,
  STORM_CHARGE_TICKS,
  STORM_RADIUS_TILES,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
  TUNNEL_BUILD_TICKS_PER_TILE,
  TUNNEL_TILE_COST,
  cargoCapacity,
  isBuildingKind,
  tileCenter,
} from "../../packages/content/src";
import {
  TICKS_PER_SECOND,
  TILE,
  type BattlefieldId,
  type EntityKind,
  type GameMode,
} from "../../packages/shared/src";
import {
  createGame,
  hashState,
  headquarters,
  step,
  submitCommand,
} from "../../packages/simulation/src";
import {
  almanacEntries,
  almanacEntry,
} from "../../apps/web/src/ui/almanac-data";
import { countWord } from "../../apps/web/src/ui/number-words";
import {
  computeRulesFingerprint,
  loadSavedGame,
  parseSavedGame,
  rulesFingerprint,
  saveGame,
  savedRulesMatch,
  simulationRulesSnapshot,
  type SaveStore,
} from "../../apps/web/src/saved-game";

function createMemoryStore(initial: string | null = null): SaveStore & {
  raw: string | null;
} {
  const store = {
    raw: initial,
    getItem: () => store.raw,
    setItem: (_k: string, val: string) => {
      store.raw = val;
    },
    removeItem: () => {
      store.raw = null;
    },
  };
  return store;
}

describe("Almanac <-> @bac/content numeric rule parity (#1044)", () => {
  it("keeps every Almanac stat row and role-prose figure synchronized with @bac/content", () => {
    const entries = almanacEntries();
    const allKinds = Object.keys(DEFINITIONS) as EntityKind[];
    expect(entries).toHaveLength(allKinds.length);

    for (const kind of allKinds) {
      const def = DEFINITIONS[kind];
      const entry = almanacEntry(kind);
      const stats = new Map(
        [...entry.headline, ...entry.details].map((s) => [s.label, s.value]),
      );

      expect(entry.name).toBe(def.name);
      expect(stats.get("Health")).toBe(String(def.health));
      if (def.shield > 0) {
        expect(stats.get("Shield")).toBe(String(def.shield));
      }
      if (def.cost > 0) {
        const costKey = stats.has("Base cost") ? "Base cost" : "Cost";
        expect(stats.get(costKey)).toBe(`◆ ${def.cost}`);
      }
      if (isBuildingKind(kind)) {
        const side = FOOTPRINT[kind] * 2 + 1;
        expect(stats.get("Footprint")).toBe(
          side === 1 ? "1 tile" : `${side}×${side} tiles`,
        );
      }
    }

    expect(almanacEntry("shielded-sentinel").role).toContain(
      `${DEFINITIONS["shielded-sentinel"].shield}-point shield`,
    );
    expect(almanacEntry("uav").role).toContain(
      `${DEFINITIONS.uav.munitions!.load} munitions`,
    );
    expect(almanacEntry("troop-transport").role).toContain(
      `up to ${countWord(DEFINITIONS["troop-transport"].transport!.capacity)} Sentinels`,
    );
    expect(almanacEntry("attack-dog").role).toContain(
      `for ${DEFINITIONS["attack-dog"].pin!.ticks / TICKS_PER_SECOND} seconds`,
    );
    expect(almanacEntry("attack-dog").role).toContain(
      `for ${DEFINITIONS["attack-dog"].pin!.immunityTicks / TICKS_PER_SECOND} seconds`,
    );
    expect(almanacEntry("bulldozer").role).toContain(
      `after ${countWord(OBSTACLE_CLEAR_TICKS / TICKS_PER_SECOND)} seconds`,
    );
    expect(almanacEntry("heavy-harvester").role).toContain(
      `carries ${countWord(cargoCapacity("heavy-harvester") / HARVEST_CAPACITY)} loads`,
    );
    const depotSide = FOOTPRINT["repair-depot"] * 2 + 1;
    expect(almanacEntry("repair-depot").role).toContain(
      `A ${depotSide}×${depotSide} hangar`,
    );
    const ext = DEFINITIONS["crystal-extractor"].extractor!;
    expect(almanacEntry("crystal-extractor").role).toContain(
      `within ${ext.rangeTiles} tiles`,
    );
    expect(almanacEntry("crystal-extractor").role).toContain(
      `takes ${ext.amount} crystals from that field every ${ext.intervalTicks / TICKS_PER_SECOND} seconds`,
    );
    const stormSide = STORM_RADIUS_TILES * 2 + 1;
    expect(almanacEntry("storm-beacon").role).toContain(
      `for ${countWord(STORM_CHARGE_TICKS / (60 * TICKS_PER_SECOND))} minutes`,
    );
    expect(almanacEntry("storm-beacon").role).toContain(
      `${stormSide}×${stormSide} square`,
    );
    expect(almanacEntry("thief").role).toContain(`${THIEF_STEAL_PERCENT}%`);
    expect(almanacEntry("thief").role).toContain(`${THIEF_STEAL_CAP}`);
    expect(almanacEntry("headquarters").note).toContain(`◆ ${SCAN_COST}`);
    expect(almanacEntry("headquarters").note).toContain(
      `${SCAN_TICKS / TICKS_PER_SECOND} s`,
    );
    expect(almanacEntry("port").note).toContain(
      `${REPAIR_STATIONS.port!.radius / TILE} tiles`,
    );
    expect(
      almanacEntry("tunnel-entrance").headline.find((s) => s.label === "Cost")
        ?.value,
    ).toContain(`${TUNNEL_TILE_COST} credits`);
    expect(
      almanacEntry("tunnel-entrance").details.find(
        (s) => s.label === "Build time",
      )?.value,
    ).toContain(`${TUNNEL_BUILD_TICKS_PER_TILE / TICKS_PER_SECOND} s`);
  });
});

describe("SavedGame browser envelope trajectory equivalence & rulesFingerprint guard (#1044)", () => {
  it("preserves exact hashState trajectories across mid-flight browser save/load on every battlefield", () => {
    const cases: { battlefield: BattlefieldId; mode: GameMode }[] = (
      Object.keys(BATTLEFIELDS) as BattlefieldId[]
    ).map((id) => ({
      battlefield: id,
      mode: id === "tidal-reach" ? "naval" : "skirmish",
    }));
    cases.push({ battlefield: "verdant-divide", mode: "survival" });

    for (const { battlefield, mode } of cases) {
      const continuous = createGame(1044, battlefield, mode);
      const hq0 = headquarters(continuous, 0)!;
      submitCommand(continuous, {
        playerId: 0,
        tick: continuous.tick,
        type: "produce",
        headquartersId: hq0.id,
        kind: "soldier",
      });
      for (let t = 0; t < 18; t++) step(continuous);

      // Schedule a future command inside the [tick, tick + 1200] pending lead window before saving
      const movable = continuous.entities.find(
        (e) => e.owner === 0 && e.kind === "soldier",
      );
      if (movable) {
        submitCommand(continuous, {
          playerId: 0,
          tick: continuous.tick + 8,
          type: "move",
          entityIds: [movable.id],
          destination: tileCenter(
            Math.min(
              continuous.map.width - 5,
              Math.floor(movable.x / TILE) + 2,
            ),
            Math.floor(movable.y / TILE),
          ),
        });
      }

      const store = createMemoryStore();
      expect(
        saveGame(continuous, store, 1_700_000_000_000, { 1: [hq0.id] }),
      ).toBe(true);
      const loaded = loadSavedGame(store);
      expect(loaded.ok, `failed loading ${battlefield} (${mode})`).toBe(true);
      if (!loaded.ok) continue;

      expect(hashState(loaded.state)).toBe(hashState(continuous));
      expect(loaded.saved.controlGroups).toEqual({ 1: [hq0.id] });

      for (let t = 0; t < 24; t++) {
        step(continuous);
        step(loaded.state);
      }
      expect(hashState(loaded.state)).toBe(hashState(continuous));
    }
  });

  it("refuses rule-drifted envelopes without overwriting an existing valid saved slot", () => {
    const liveFp = rulesFingerprint();
    expect(liveFp).toMatch(/^[0-9a-f]{8}$/);
    expect(computeRulesFingerprint(simulationRulesSnapshot())).toBe(liveFp);

    // Every hashed gameplay rule key in simulationRulesSnapshot() MUST perturb rulesFingerprint() when retuned
    const baseRules = simulationRulesSnapshot();
    for (const [key, val] of Object.entries(baseRules)) {
      const mutated = {
        ...baseRules,
        [key]:
          typeof val === "number"
            ? val + 1
            : { ...(val as Record<string, unknown>), __driftProbe: 1 },
      };
      const driftedFp = computeRulesFingerprint(mutated);
      expect(driftedFp, `key ${key} did not affect rulesFingerprint`).not.toBe(
        liveFp,
      );
      expect(savedRulesMatch(driftedFp, liveFp)).toBe(false);
    }

    // Attempting to parse a rule-drifted envelope fails cleanly, and a bad save never clobbers a valid slot
    const validMatch = createGame(99);
    const store = createMemoryStore();
    expect(saveGame(validMatch, store, 1_000)).toBe(true);
    const originalRaw = store.raw!;

    const driftedEnvelope = JSON.parse(originalRaw) as Record<string, unknown>;
    driftedEnvelope.rules = computeRulesFingerprint({
      ...baseRules,
      mineDamage: Number(baseRules.mineDamage) + 5,
    });
    const driftedRes = parseSavedGame(JSON.stringify(driftedEnvelope));
    expect(driftedRes.ok).toBe(false);

    // Attempting to save an ended match refuses and preserves the existing valid slot intact
    const endedMatch = createGame(99);
    endedMatch.outcome = "blue";
    expect(saveGame(endedMatch, store, 2_000)).toBe(false);
    expect(store.raw).toBe(originalRaw);
    expect(loadSavedGame(store).ok).toBe(true);
  });
});
