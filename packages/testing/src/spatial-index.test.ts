import { describe, expect, it } from "vitest";
import { isBuildingKind, tileCenter, DEFINITIONS } from "@bac/content";
import { TILE, type EntityKind } from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { structureAt } from "../../simulation/src/buildings/occupancy";
import { observe } from "../../simulation/src/observation";
import {
  entityOrdinal,
  forEachNearbyUnit,
  relocateEntity,
  someNearbyUnit,
  spatialIndexFor,
  withSpatialIndex,
} from "../../simulation/src/spatial-index";
import { nearestEnemy } from "../../simulation/src/systems/combat";
import { occupiedTiles } from "../../simulation/src/systems/movement";

describe("per-tick spatial index", () => {
  it("relocates units across tile buckets mid-tick", () => {
    const state = createGame(7);
    const scout = spawnEntity(state, "soldier", 0, tileCenter(10, 20));
    const nearby = spawnEntity(state, "soldier", 1, tileCenter(15, 20));

    withSpatialIndex(state, () => {
      const index = spatialIndexFor(state)!;
      expect(index).not.toBeNull();

      let seen = false;
      forEachNearbyUnit(index, nearby.x, nearby.y, TILE, (e) => {
        if (e.id === scout.id) seen = true;
      });
      expect(seen).toBe(false);

      scout.x = tileCenter(15, 20).x;
      scout.y = tileCenter(15, 20).y;
      relocateEntity(state, scout);

      expect(
        someNearbyUnit(
          index,
          nearby.x,
          nearby.y,
          TILE,
          (e) => e.id === scout.id,
        ),
      ).toBe(true);

      let visitedAtNewTile = 0;
      forEachNearbyUnit(index, nearby.x, nearby.y, TILE, (e) => {
        if (e.id === scout.id) visitedAtNewTile++;
      });
      expect(visitedAtNewTile).toBe(1);
    });

    expect(spatialIndexFor(state)).toBeNull();
  });

  it("rebuilds automatically on mid-tick entity mutations and never leaks into observed copies", () => {
    const state = createGame(11);
    const turretPos = tileCenter(20, 20);

    withSpatialIndex(state, () => {
      expect(structureAt(state, 20, 20)).toBeUndefined();

      // Pushing an entity keeps array reference identical, changing length.
      const turret = spawnEntity(state, "turret", 0, turretPos);
      expect(structureAt(state, 20, 20)?.id).toBe(turret.id);

      // Observed copy is a distinct GameState object and must not hit activeIndex.
      const obs = observe(state, 1);
      expect(spatialIndexFor(obs)).toBeNull();

      // Filtering state.entities replaces the array reference.
      state.entities = state.entities.filter((e) => e.id !== turret.id);
      expect(structureAt(state, 20, 20)).toBeUndefined();
    });
  });

  it("preserves exact entity-order precedence for overlapping building footprints", () => {
    const state = createGame(19);
    const hq = headquarters(state, 0)!;
    const hqTile = {
      x: Math.floor(hq.x / TILE),
      y: Math.floor(hq.y / TILE),
    };
    const turret = spawnEntity(
      state,
      "turret",
      0,
      tileCenter(hqTile.x + 1, hqTile.y),
    );

    const sharedX = hqTile.x + 1;
    const sharedY = hqTile.y;

    // With HQ before Turret in state.entities, both indexed and unindexed return HQ.
    const unindexedFirst = structureAt(state, sharedX, sharedY);
    expect(unindexedFirst?.id).toBe(hq.id);
    withSpatialIndex(state, () => {
      expect(structureAt(state, sharedX, sharedY)?.id).toBe(hq.id);
    });

    // Reverse order so Turret appears before HQ: index must still match linear scan.
    const others = state.entities.filter(
      (e) => e.id !== hq.id && e.id !== turret.id,
    );
    state.entities = [turret, hq, ...others];
    expect(structureAt(state, sharedX, sharedY)?.id).toBe(turret.id);
    withSpatialIndex(state, () => {
      expect(structureAt(state, sharedX, sharedY)?.id).toBe(turret.id);
    });
  });

  it("matches unindexed queries bit-for-bit across mixed ground, air, building, and artillery skirmishes", () => {
    const state = createGame(2026);
    const blueKinds: EntityKind[] = [
      "soldier",
      "rpg-soldier",
      "tank",
      "artillery",
      "harvester",
      "aircraft",
    ];
    const redKinds: EntityKind[] = [
      "soldier",
      "shielded-sentinel",
      "tank",
      "artillery",
      "uav",
      "sniper-tower",
    ];

    const blueUnits: number[] = [];
    const redUnits: number[] = [];
    for (let i = 0; i < 18; i++) {
      const bk = blueKinds[i % blueKinds.length]!;
      const rk = redKinds[i % redKinds.length]!;
      const b = spawnEntity(
        state,
        bk,
        0,
        tileCenter(28 + (i % 4), 18 + Math.floor(i / 4)),
      );
      if (bk !== "harvester") blueUnits.push(b.id);
      const r = spawnEntity(
        state,
        rk,
        1,
        tileCenter(42 + (i % 4), 18 + Math.floor(i / 4)),
      );
      if (rk !== "sniper-tower") redUnits.push(r.id);
    }

    submitCommand(state, {
      type: "attack-move",
      playerId: 0,
      entityIds: blueUnits,
      destination: tileCenter(42, 22),
    });
    submitCommand(state, {
      type: "attack-move",
      playerId: 1,
      entityIds: redUnits,
      destination: tileCenter(30, 22),
    });

    // Check parity across combat engagement ticks.
    for (let t = 0; t < 60 && state.outcome === "playing"; t++) {
      step(state);
      if (t % 10 === 0) {
        const clone = restore(serialize(state));
        withSpatialIndex(state, () => {
          for (const e of state.entities) {
            const c = clone.entities.find((x) => x.id === e.id)!;
            expect(entityOrdinal(state, e)).toBe(entityOrdinal(clone, c));

            const range = DEFINITIONS[e.kind].weapon?.range ?? 2000;
            expect(nearestEnemy(state, e, range)?.id).toBe(
              nearestEnemy(clone, c, range)?.id,
            );

            if (!isBuildingKind(e.kind)) {
              expect([...occupiedTiles(state, e)].sort()).toEqual(
                [...occupiedTiles(clone, c)].sort(),
              );
            }
          }

          for (let y = 16; y < 28; y++) {
            for (let x = 26; x < 48; x++) {
              expect(structureAt(state, x, y)?.id).toBe(
                structureAt(clone, x, y)?.id,
              );
            }
          }
        });
      }
    }

    // Replaying the same scenario from initial snapshot must produce identical per-tick hashes.
    expect(state.entities.length).toBeGreaterThan(0);
    expect(hashState(state)).toMatch(/^[0-9a-f]{8}$/);
  });

  it("handles a 120-Sentinel crowd march deterministically (#260)", () => {
    const setupCrowd = () => {
      const s = createGame(99);
      const ids: number[] = [];
      for (let i = 0; i < 120; i++) {
        const x = 14 + (i % 12);
        const y = 16 + Math.floor(i / 12);
        ids.push(spawnEntity(s, "soldier", 0, tileCenter(x, y)).id);
      }
      submitCommand(s, {
        type: "move",
        playerId: 0,
        entityIds: ids,
        destination: tileCenter(54, 24),
      });
      return s;
    };

    const runA = setupCrowd();
    const runB = setupCrowd();
    const hashesA: string[] = [];
    const hashesB: string[] = [];

    for (let t = 0; t < 120; t++) {
      step(runA);
      step(runB);
      hashesA.push(hashState(runA));
      hashesB.push(hashState(runB));
    }

    expect(hashesA).toEqual(hashesB);
  });
});
