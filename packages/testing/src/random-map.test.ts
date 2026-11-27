import { describe, expect, it } from "vitest";
import type { GameState, PlayerId } from "@bac/shared";
import {
  BATTLEFIELDS,
  OBSTACLE_CLEAR_TICKS,
  RANDOM_MAP_VERSION,
  SUPPLY_DROP,
  SUPPLY_SITES,
  TERRAIN_BRIDGE,
  TERRAIN_FOREST,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  createRandomBattlefield,
  supplyRegion,
  supplySitesFor,
  tileCenter,
  validateSupplyCentre,
  validateSupplySites,
  verifyRandomBattlefield,
} from "@bac/content";
import {
  createGame,
  distance,
  findPath,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  supplyDropSite,
  walkable,
} from "@bac/simulation";
import { rulesetId } from "../../../apps/web/src/records";
import { advance } from "./index";

const SEED_CORPUS = [
  0, 1, 2, 7, 42, 1337, 2026, 999999, 0x7fffffff, 0xffffffff,
];

describe("Randomly Generated Map (#299)", () => {
  it("keeps Verdant Divide as default and rejects unknown battlefield ids", () => {
    expect(createGame()).toEqual(createGame(2026, "verdant-divide"));
    expect(() =>
      createGame(2026, "unknown-map" as unknown as "random"),
    ).toThrow(/Unknown battlefield/);
  });

  it("generates symmetric maps with two separate routes across ten representative seeds", () => {
    const terrainSignatures = new Set<string>();
    let sawWater = false;
    let sawBridge = false;
    let sawRock = false;
    let sawForest = false;

    for (const seed of SEED_CORPUS) {
      const state = createGame(seed, "random");
      const { map } = state;

      expect(map.id).toBe("random");
      expect(map.generatorVersion).toBe(RANDOM_MAP_VERSION);
      expect(state.seed).toBe(seed >>> 0);

      const check = verifyRandomBattlefield(map);
      expect(check.ok, `seed ${seed}: ${check.reason ?? ""}`).toBe(true);
      expect(check.primaryRouteLength).toBeGreaterThan(20);
      expect(check.alternateRouteLength).toBeGreaterThan(20);

      // Equal home deposit reserves and equal starting mining travel distance
      const blueHarvester = state.entities.find(
        (e) => e.kind === "harvester" && e.owner === 0,
      )!;
      const redHarvester = state.entities.find(
        (e) => e.kind === "harvester" && e.owner === 1,
      )!;
      const blueHome = map.deposits[0]!;
      const redHome = map.deposits[1]!;
      expect(blueHome.amount).toBe(redHome.amount);
      expect(distance(blueHarvester, blueHome)).toBe(
        distance(redHarvester, redHome),
      );
      const bluePath = findPath(state, blueHarvester, blueHome);
      const redPath = findPath(state, redHarvester, redHome);
      expect(bluePath.length).toBeGreaterThan(0);
      expect(bluePath.length).toBe(redPath.length);

      // Both HQs and rallies are valid and mirrored
      const [blueHqTile, redHqTile] = BATTLEFIELDS.random.headquarters;
      expect(headquarters(state, 0)).toBeDefined();
      expect(headquarters(state, 1)).toBeDefined();
      expect(walkable(state, blueHqTile[0] + 2, blueHqTile[1] - 2)).toBe(true);
      expect(walkable(state, redHqTile[0] - 2, redHqTile[1] + 2)).toBe(true);

      terrainSignatures.add(map.terrain.join(""));
      if (map.terrain.includes(TERRAIN_WATER)) sawWater = true;
      if (map.terrain.includes(TERRAIN_BRIDGE)) sawBridge = true;
      if (map.terrain.includes(TERRAIN_ROCK)) sawRock = true;
      if (map.terrain.includes(TERRAIN_FOREST)) sawForest = true;
    }

    // Genuine layout diversity across seeds
    expect(terrainSignatures.size).toBeGreaterThan(1);
    expect(sawWater).toBe(true);
    expect(sawBridge).toBe(true);
    expect(sawRock).toBe(true);
    expect(sawForest).toBe(true);
  });

  it("reproduces the exact same map and state for the same seed, and varies across seeds", () => {
    const first = createGame(424242, "random");
    const second = createGame(424242, "random");
    const other = createGame(777777, "random");

    expect(first).toEqual(second);
    expect(hashState(first)).toBe(hashState(second));
    expect(first.map.terrain).not.toEqual(other.map.terrain);
    expect(first.map).toMatchObject(createRandomBattlefield(424242));
  });

  it("retains Fog of War observation for deposits and enemy entities on generated maps", () => {
    const state = createGame(123456, "random");
    const blueView = observe(state, 0);
    const redView = observe(state, 1);

    // Neither side sees the opposing headquarters at tick 0
    expect(
      blueView.entities.some((e) => e.kind === "headquarters" && e.owner === 1),
    ).toBe(false);
    expect(
      redView.entities.some((e) => e.kind === "headquarters" && e.owner === 0),
    ).toBe(false);

    // Each side sees its own home deposit, not the opponent's home deposit
    expect(blueView.map.deposits.some((d) => d.id === 1)).toBe(true);
    expect(blueView.map.deposits.some((d) => d.id === 2)).toBe(false);
    expect(redView.map.deposits.some((d) => d.id === 2)).toBe(true);
    expect(redView.map.deposits.some((d) => d.id === 1)).toBe(false);

    // Most of the battlefield starts shrouded
    const exploredBlue = state.explored[0].filter((t) => t === 1).length;
    expect(exploredBlue).toBeGreaterThan(0);
    expect(exploredBlue).toBeLessThan(state.map.terrain.length / 4);
  });

  it("preserves generated topology, seed, and generatorVersion across serialize/restore and rejects corrupt snapshots", () => {
    const state = createGame(314159, "random");
    advance(state, 80, [1]);

    const snapshot = serialize(state);
    const restored = restore(snapshot);
    expect(restored.map.id).toBe("random");
    expect(restored.map.generatorVersion).toBe(RANDOM_MAP_VERSION);
    expect(restored.seed).toBe(314159);
    expect(restored.map.terrain).toEqual(state.map.terrain);
    expect(restored.map.deposits).toEqual(state.map.deposits);

    advance(state, 160, [1]);
    advance(restored, 160, [1]);
    expect(hashState(restored)).toBe(hashState(state));

    // Legacy Verdant Divide snapshot without map.id or generatorVersion restores cleanly
    const legacy = JSON.parse(serialize(createGame(2026))) as Record<
      string,
      unknown
    >;
    const legacyMap = legacy.map as Record<string, unknown>;
    delete legacyMap.id;
    delete legacyMap.generatorVersion;
    expect(() => restore(JSON.stringify(legacy))).not.toThrow();

    // Corrupt map.id is rejected
    const badId = JSON.parse(snapshot) as { map: { id: string } };
    badId.map.id = "bogus-map";
    expect(() => restore(JSON.stringify(badId))).toThrow(
      /Invalid battlefield in snapshot/,
    );

    // Corrupt generatorVersion is rejected
    for (const badVersion of [0, -1, 1.5, "1", null]) {
      const badGen = JSON.parse(snapshot) as {
        map: { generatorVersion: unknown };
      };
      badGen.map.generatorVersion = badVersion;
      expect(() => restore(JSON.stringify(badGen))).toThrow(
        /Invalid map generator version/,
      );
    }

    // Corrupt terrain code is rejected
    const badTerrain = JSON.parse(snapshot) as { map: { terrain: number[] } };
    badTerrain.map.terrain[0] = 99;
    expect(() => restore(JSON.stringify(badTerrain))).toThrow(
      /Unsupported or invalid snapshot/,
    );
  });

  it("computes fair mirrored supply drop sites on generated maps and validates them on restore", () => {
    for (const seed of [42, 101, 2026, 424242, 777777]) {
      const state = createGame(seed, "random");
      const sites = supplySitesFor(state.map);
      expect(() =>
        validateSupplySites(state.map, sites.region, sites.headquarters),
      ).not.toThrow();
      expect(() =>
        validateSupplyCentre(sites.region, sites.centre),
      ).not.toThrow();
      // Drop 0 lands on the centre pair, drops 1 & 2 mirror each other.
      const d0 = supplyDropSite(seed, 0, state.map);
      const d1 = supplyDropSite(seed, 1, state.map);
      const d2 = supplyDropSite(seed, 2, state.map);
      expect(state.map.terrain[d0.tileY * state.map.width + d0.tileX]).toBe(0);
      expect(d2).toEqual({
        tileX: state.map.width - 1 - d1.tileX,
        tileY: state.map.height - 1 - d1.tileY,
      });
    }

    // Advance past first supply-drop landing, restore mid-crate, and continue identically.
    const state = createGame(424242, "random");
    advance(state, SUPPLY_DROP.firstLandTick + 40, [0, 1]);
    expect(state.supplyDrop).not.toBeNull();
    const snapshot = serialize(state);
    const restored = restore(snapshot);
    expect(restored.supplyDrop).toEqual(state.supplyDrop);
    advance(state, 160, [0, 1]);
    advance(restored, 160, [0, 1]);
    expect(hashState(restored)).toBe(hashState(state));

    // Tampering with the crate's tile in a random-map snapshot is rejected.
    const tampered = JSON.parse(snapshot) as {
      supplyDrop: { tileX: number; tileY: number };
    };
    tampered.supplyDrop.tileX = 1;
    tampered.supplyDrop.tileY = 1;
    expect(() => restore(JSON.stringify(tampered))).toThrow(
      /Invalid supply drop in snapshot/,
    );

    // A corrupt random-map snapshot whose terrain leaves zero supply sites is rejected.
    const emptyRegion = JSON.parse(serialize(createGame(42, "random"))) as {
      map: { terrain: number[] };
      bridges: unknown[];
    };
    emptyRegion.map.terrain = emptyRegion.map.terrain.map(() => TERRAIN_ROCK);
    // No bridge stands on all-rock terrain (#594).
    emptyRegion.bridges = [];
    expect(() => restore(JSON.stringify(emptyRegion))).toThrow(
      /Invalid battlefield in snapshot/,
    );
  });

  it("keeps random-map rulesetId versioned and distinct from fixed maps without changing Verdant Divide or Copper Spring", () => {
    const verdant = createGame(2026, "verdant-divide").map;
    const copper = createGame(2026, "copper-spring").map;
    const randomV1 = createGame(424242, "random").map;
    const randomV2 = { ...randomV1, generatorVersion: 2 };

    expect(rulesetId(verdant)).not.toBe(rulesetId(copper));
    expect(rulesetId(randomV1)).not.toBe(rulesetId(verdant));
    expect(rulesetId(randomV1)).not.toBe(rulesetId(copper));
    expect(rulesetId(randomV1)).not.toBe(rulesetId(randomV2));
  });

  it("supports Survival mode on generated maps across serialize/restore", () => {
    const state = createGame(424242, "random", "survival");
    expect(state.mode).toBe("survival");
    expect(state.map.id).toBe("random");
    const restored = restore(serialize(state));
    expect(restored.mode).toBe("survival");
    expect(restored.map.terrain).toEqual(state.map.terrain);
  });

  describe("random supply drop schedules across Bulldozer terrain clearing", () => {
    const findSupplyExpandingRock = (
      state: GameState,
    ): { rockX: number; rockY: number; adjX: number; adjY: number } => {
      const { width, height, terrain } = state.map;
      const baseCount = supplyRegion(state.map).length;
      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const;
      for (let y = 2; y <= height - 3; y++) {
        for (let x = 19; x <= 52; x++) {
          const idx = y * width + x;
          if (terrain[idx] !== TERRAIN_ROCK) continue;
          const adj = dirs.find(
            ([dx, dy]) => terrain[(y + dy) * width + (x + dx)] === TERRAIN_OPEN,
          );
          if (!adj) continue;
          terrain[idx] = TERRAIN_OPEN;
          const expandedCount = supplyRegion(state.map).length;
          terrain[idx] = TERRAIN_ROCK;
          if (expandedCount > baseCount) {
            return { rockX: x, rockY: y, adjX: x + adj[0], adjY: y + adj[1] };
          }
        }
      }
      throw new Error("Expected a mid-band rock that expands supplyRegion");
    };

    const clearRockLegally = (
      state: GameState,
      owner: PlayerId,
      target: { rockX: number; rockY: number; adjX: number; adjY: number },
    ) => {
      const { width } = state.map;
      const beforeDynamic = supplyRegion(state.map).length;
      const beforeCatalogue = supplySitesFor(state.map).region.length;
      const dozer = spawnEntity(
        state,
        "bulldozer",
        owner,
        tileCenter(target.adjX, target.adjY),
      );
      expect(
        submitCommand(state, {
          type: "clear-obstacle",
          playerId: owner,
          tick: state.tick,
          entityIds: [dozer.id],
          tileX: target.rockX,
          tileY: target.rockY,
        }).ok,
      ).toBe(true);
      let sawClearedEvent = false;
      for (let i = 0; i < OBSTACLE_CLEAR_TICKS + 40; i++) {
        step(state);
        if (state.events.some((e) => e.type === "obstacle-cleared"))
          sawClearedEvent = true;
        if (state.map.terrain[target.rockY * width + target.rockX] === 0) break;
      }
      expect(sawClearedEvent).toBe(true);
      expect(state.map.terrain[target.rockY * width + target.rockX]).toBe(
        TERRAIN_OPEN,
      );
      // Clearing genuinely expanded the terrain-derived 3x3-open region,
      // while the match's immutable supply catalogue stayed unchanged.
      expect(supplyRegion(state.map).length).toBeGreaterThan(beforeDynamic);
      expect(supplySitesFor(state.map).region.length).toBe(beforeCatalogue);
    };

    const secondAnnounce =
      SUPPLY_DROP.firstLandTick +
      SUPPLY_DROP.intervalTicks -
      SUPPLY_DROP.noticeTicks;
    const secondLand = SUPPLY_DROP.firstLandTick + SUPPLY_DROP.intervalTicks;
    const thirdAnnounce =
      SUPPLY_DROP.firstLandTick +
      2 * SUPPLY_DROP.intervalTicks -
      SUPPLY_DROP.noticeTicks;

    // Both owners' clear-while-announced scenarios start from the same
    // untouched match at the second crate's announcement. It is stepped once
    // and copied with structuredClone, which keeps the live in-memory state
    // exactly, unlike serialize/restore, the path these cases check.
    let announced: GameState | undefined;
    const matchAtSecondAnnounce = (): GameState => {
      if (!announced) {
        announced = createGame(424242, "random");
        while (announced.tick < secondAnnounce + 5) step(announced);
      }
      return structuredClone(announced);
    };

    it.each([0, 1] as const)(
      "stay serializable when owner %i clears a supply-expanding rock",
      (owner: PlayerId) => {
        // Pick a deterministic seed with a mid-band rock that expands eligible
        // sites; red clears blue's rock mirrored by the half turn.
        const probe = createGame(424242, "random");
        const blueRock = findSupplyExpandingRock(probe);
        const target =
          owner === 0
            ? blueRock
            : {
                rockX: probe.map.width - 1 - blueRock.rockX,
                rockY: probe.map.height - 1 - blueRock.rockY,
                adjX: probe.map.width - 1 - blueRock.adjX,
                adjY: probe.map.height - 1 - blueRock.adjY,
              };
        // A) Clear with no active crate -> restore -> continue through drop 0 and drop 1.
        const beforeCrate = createGame(424242, "random");
        expect(beforeCrate.supplyDrop).toBeNull();
        clearRockLegally(beforeCrate, owner, target);
        expect(beforeCrate.supplyDrop).toBeNull();

        const restoredBefore = restore(serialize(beforeCrate));
        expect(hashState(restoredBefore)).toBe(hashState(beforeCrate));

        const checkpoints = [
          SUPPLY_DROP.firstLandTick - SUPPLY_DROP.noticeTicks + 1,
          SUPPLY_DROP.firstLandTick + 1,
          secondAnnounce + 1,
          secondLand + 1,
        ];
        for (const tickTarget of checkpoints) {
          while (beforeCrate.tick < tickTarget) {
            step(beforeCrate);
            step(restoredBefore);
          }
          expect(restoredBefore.supplyDrop).toEqual(beforeCrate.supplyDrop);
          expect(hashState(restoredBefore)).toBe(hashState(beforeCrate));
        }
        expect(beforeCrate.supplyDrop).not.toBeNull();

        // B) Clear while region-indexed crate (drop 1) is announced -> restore while
        // announced -> continue to landed -> restore while landed -> continue to drop 2.
        const duringCrate = matchAtSecondAnnounce();
        expect(duringCrate.supplyDrop).not.toBeNull();
        expect(duringCrate.tick).toBeLessThan(duringCrate.supplyDrop!.landTick);

        clearRockLegally(duringCrate, owner, target);
        expect(duringCrate.supplyDrop).not.toBeNull();
        expect(duringCrate.tick).toBeLessThan(duringCrate.supplyDrop!.landTick);

        const announcedSnap = serialize(duringCrate);
        const restoredAnnounced = restore(announcedSnap);
        expect(restoredAnnounced.supplyDrop).toEqual(duringCrate.supplyDrop);
        expect(hashState(restoredAnnounced)).toBe(hashState(duringCrate));

        // Tampering with the crate site after a legal clear is still rejected.
        const tamperedCrate = JSON.parse(announcedSnap) as {
          supplyDrop: { tileX: number; tileY: number };
        };
        tamperedCrate.supplyDrop.tileX =
          tamperedCrate.supplyDrop.tileX === 25 ? 26 : 25;
        expect(() => restore(JSON.stringify(tamperedCrate))).toThrow(
          /Invalid supply drop in snapshot/,
        );

        // Advance into landed phase, verify parity, then restore again while landed.
        while (duringCrate.tick < secondLand + 20) {
          step(duringCrate);
          step(restoredAnnounced);
        }
        expect(duringCrate.supplyDrop).not.toBeNull();
        expect(duringCrate.tick).toBeGreaterThanOrEqual(
          duringCrate.supplyDrop!.landTick,
        );
        expect(restoredAnnounced.supplyDrop).toEqual(duringCrate.supplyDrop);
        expect(hashState(restoredAnnounced)).toBe(hashState(duringCrate));

        const restoredLanded = restore(serialize(duringCrate));
        expect(restoredLanded.supplyDrop).toEqual(duringCrate.supplyDrop);
        expect(hashState(restoredLanded)).toBe(hashState(duringCrate));

        // Continue through expiry and drop 2 announcement.
        while (duringCrate.tick < thirdAnnounce + 10) {
          step(duringCrate);
          step(restoredAnnounced);
          step(restoredLanded);
        }
        expect(duringCrate.supplyDrop).not.toBeNull();
        expect(restoredAnnounced.supplyDrop).toEqual(duringCrate.supplyDrop);
        expect(restoredLanded.supplyDrop).toEqual(duringCrate.supplyDrop);
        expect(hashState(restoredAnnounced)).toBe(hashState(duringCrate));
        expect(hashState(restoredLanded)).toBe(hashState(duringCrate));
      },
    );

    it("rejects tampered random supply sites and keeps fixed maps' static schedules", () => {
      // Corrupt or tampered map.supplySites snapshots are rejected.
      const validRandomSnap = serialize(createGame(424242, "random"));
      const missingSites = JSON.parse(validRandomSnap) as {
        map: { supplySites?: unknown };
      };
      delete missingSites.map.supplySites;
      expect(() => restore(JSON.stringify(missingSites))).toThrow(
        /Invalid battlefield in snapshot/,
      );

      const asymmetricSites = JSON.parse(validRandomSnap) as {
        map: { supplySites: { region: { tileX: number; tileY: number }[] } };
      };
      asymmetricSites.map.supplySites.region.pop();
      expect(() => restore(JSON.stringify(asymmetricSites))).toThrow(
        /Invalid battlefield in snapshot/,
      );

      const badCentre = JSON.parse(validRandomSnap) as {
        map: { supplySites: { centre: { tileX: number; tileY: number } } };
      };
      badCentre.map.supplySites.centre = { tileX: 20, tileY: 2 };
      expect(() => restore(JSON.stringify(badCentre))).toThrow(
        /Invalid battlefield in snapshot/,
      );

      // Fixed maps carry no serialized supplySites, reject smuggled supplySites,
      // and keep their static supply drop schedules unchanged.
      const verdant = createGame(2026, "verdant-divide");
      const copper = createGame(2026, "copper-spring");
      expect(verdant.map.supplySites).toBeUndefined();
      expect(copper.map.supplySites).toBeUndefined();
      expect(supplySitesFor(verdant.map)).toBe(SUPPLY_SITES["verdant-divide"]);
      expect(supplySitesFor(copper.map)).toBe(SUPPLY_SITES["copper-spring"]);

      const verdantBeforeSites = [0, 1, 2, 3].map((k) =>
        supplyDropSite(2026, k, verdant.map),
      );
      const verdantRock = findSupplyExpandingRock(verdant);
      clearRockLegally(verdant, 0, verdantRock);
      const restoredVerdant = restore(serialize(verdant));
      expect(
        [0, 1, 2, 3].map((k) => supplyDropSite(2026, k, restoredVerdant.map)),
      ).toEqual(verdantBeforeSites);

      const smuggledFixed = JSON.parse(serialize(verdant)) as {
        map: { supplySites?: unknown };
      };
      smuggledFixed.map.supplySites = createGame(
        424242,
        "random",
      ).map.supplySites;
      expect(() => restore(JSON.stringify(smuggledFixed))).toThrow(
        /Invalid battlefield in snapshot/,
      );
    });
  });
});
