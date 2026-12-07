import { describe, expect, it } from "vitest";
import type { PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  playerSlot,
  restore,
  serialize,
  spawnEntity,
} from "@bac/simulation";
import { resolveDrones } from "../../simulation/src/systems/drones";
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

    expect(Object.keys(Object.prototype)).toEqual(protoBefore);
    expect(Object.keys(Array.prototype)).toEqual(arrProtoBefore);
    expect(({} as Record<string, unknown>)[0]).toBeUndefined();
  });
});
