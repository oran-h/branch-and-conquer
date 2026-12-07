import { describe, expect, it } from "vitest";
import { TILE, type PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  playerSlot,
  restore,
  serialize,
  spawnEntity,
} from "@bac/simulation";
import { resolveDrones } from "../../simulation/src/systems/drones";
import { resolveSupplyDrops } from "../../simulation/src/systems/supply-drops";
import { updateTerritory } from "../../simulation/src/systems/territory";
import { revealVision } from "../../simulation/src/systems/vision";

describe("snapshot and player slot prototype-pollution hardening", () => {
  it("refuses snapshots whose entities or players carry invalid owners", () => {
    const base = createGame(42);
    const json = serialize(base);

    for (const badOwner of [
      "__proto__",
      "constructor",
      "prototype",
      2,
      -1,
      null,
      "0",
    ]) {
      const entityCorrupt = JSON.parse(json);
      entityCorrupt.entities[0].owner = badOwner;
      expect(() => restore(JSON.stringify(entityCorrupt))).toThrow(
        "Unsupported or invalid snapshot",
      );

      const cmdCorrupt = JSON.parse(json);
      cmdCorrupt.commands = [{ type: "move", playerId: badOwner, tick: 0 }];
      expect(() => restore(JSON.stringify(cmdCorrupt))).toThrow(
        "Unsupported or invalid snapshot",
      );

      const mineCorrupt = JSON.parse(json);
      mineCorrupt.mines = [{ owner: badOwner, tileX: 5, tileY: 5 }];
      expect(() => restore(JSON.stringify(mineCorrupt))).toThrow(
        "Invalid mine list",
      );

      const strikeCorrupt = JSON.parse(json);
      strikeCorrupt.airstrikes = [
        {
          owner: badOwner,
          headquartersId: base.entities[0]!.id,
          tileX: 5,
          tileY: 5,
          startTick: 0,
        },
      ];
      expect(() => restore(JSON.stringify(strikeCorrupt))).toThrow(
        "Invalid pending airstrikes",
      );
    }

    for (const badPlayers of [
      null,
      [],
      [base.players[0]],
      [base.players[0], null],
    ]) {
      const playerCorrupt = JSON.parse(json);
      playerCorrupt.players = badPlayers;
      expect(() => restore(JSON.stringify(playerCorrupt))).toThrow(
        "Unsupported or invalid snapshot",
      );
    }
  });

  it("rejects corrupted non-player owners in vision, drone, and territory paths without polluting prototypes", () => {
    const clean = createGame(7);
    const baselineHash = hashState(clean);
    const restored = restore(serialize(clean));
    expect(hashState(restored)).toBe(baselineHash);

    expect(playerSlot(["a", "b"], 0)).toBe("a");
    expect(playerSlot(["a", "b"], 1)).toBe("b");
    expect(() =>
      playerSlot(["a", "b"], "__proto__" as unknown as PlayerId),
    ).toThrow("Invalid player id");

    const protoBefore = Object.keys(Object.prototype);
    const arrProtoBefore = Object.keys(Array.prototype);

    const badVisionState = createGame(7);
    badVisionState.entities[0]!.owner = "__proto__" as unknown as PlayerId;
    expect(() => revealVision(badVisionState)).toThrow("Invalid player id");

    const badTerritoryState = createGame(7);
    const scout = spawnEntity(badTerritoryState, "soldier", 0, {
      x: badTerritoryState.entities[0]!.x,
      y: badTerritoryState.entities[0]!.y,
    });
    scout.construction = 0;
    scout.owner = "__proto__" as unknown as PlayerId;
    expect(() => updateTerritory(badTerritoryState)).toThrow(
      "Invalid player id",
    );

    const badDroneState = createGame(7);
    badDroneState.drones.push({
      id: 9999,
      owner: "__proto__" as unknown as PlayerId,
      headquartersId: badDroneState.entities[0]!.id,
      x: badDroneState.entities[0]!.x,
      y: badDroneState.entities[0]!.y,
      tileX: 5,
      tileY: 5,
      health: 50,
      launchTick: 0,
    });
    expect(() => revealVision(badDroneState)).toThrow("Invalid player id");
    expect(() => resolveDrones(badDroneState)).toThrow("Invalid player id");

    const badSupplyState = createGame(7);
    badSupplyState.tick = 1200;
    badSupplyState.supplyDrop = {
      tileX: 10,
      tileY: 10,
      landTick: 1200,
      holder: null,
      progress: 0,
    };
    const dropper = spawnEntity(badSupplyState, "soldier", 0, {
      x: 10 * TILE + TILE / 2,
      y: 10 * TILE + TILE / 2,
    });
    dropper.construction = 0;
    dropper.owner = "__proto__" as unknown as PlayerId;
    expect(() => resolveSupplyDrops(badSupplyState)).toThrow(
      "Invalid player id",
    );

    const safeGarrisonSpawn = createGame(7);
    const garrison = safeGarrisonSpawn.garrisons![0]!;
    const spawned = spawnEntity(safeGarrisonSpawn, "wall", 1, garrison);
    expect(spawned.owner).toBe(1);
    expect(spawned.id).not.toBe(garrison.id);
    expect(restore(serialize(safeGarrisonSpawn)).entities.at(-1)?.owner).toBe(
      1,
    );

    expect(Object.keys(Object.prototype)).toEqual(protoBefore);
    expect(Object.keys(Array.prototype)).toEqual(arrProtoBefore);
    expect(({} as Record<string, unknown>)[0]).toBeUndefined();
  });
});
