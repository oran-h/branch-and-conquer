import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import type { EntityKind, Layer } from "@bac/shared";
import {
  canTarget,
  createGame,
  layerOf,
  spawnEntity,
  step,
} from "@bac/simulation";

/**
 * Which layer every entity kind is on and which layers its weapon hits, written
 * out in full. It is typed over `EntityKind`, so adding a kind fails the
 * typecheck until a row is added here, and each row must say what the weapon
 * hits instead of relying on the default of "both layers". A kind with no
 * weapon lists no layers.
 */
const MATRIX: Record<EntityKind, { layer: Layer; hits: readonly Layer[] }> = {
  "tunnel-entrance": { layer: "ground", hits: [] },
  headquarters: { layer: "ground", hits: [] },
  harvester: { layer: "ground", hits: [] },
  bulldozer: { layer: "ground", hits: [] },
  "heavy-harvester": { layer: "ground", hits: [] },
  soldier: { layer: "ground", hits: ["ground"] },
  "shielded-sentinel": { layer: "ground", hits: ["ground"] },
  tank: { layer: "ground", hits: ["ground", "air"] },
  medic: { layer: "ground", hits: ["ground"] },
  turret: { layer: "ground", hits: ["ground", "air"] },
  "sniper-tower": { layer: "ground", hits: ["ground"] },
  artillery: { layer: "ground", hits: ["ground"] },
  "iron-dome": { layer: "ground", hits: ["air"] },
  "rpg-soldier": { layer: "ground", hits: ["ground"] },
  grenadier: { layer: "ground", hits: ["ground"] },
  commander: { layer: "ground", hits: ["ground"] },
  refinery: { layer: "ground", hits: [] },
  port: { layer: "ground", hits: [] },
  gunboat: { layer: "ground", hits: ["ground"] },
  aircraft: { layer: "air", hits: ["ground", "air"] },
  // Unarmed (damage 0): it crashes into a Tank rather than shooting. The
  // interceptor rule in `canTarget` limits what it may be ordered against.
  "anti-tank-drone": { layer: "air", hits: [] },
};

const KINDS = Object.keys(DEFINITIONS) as EntityKind[];

describe("targeting matrix", () => {
  it("has a row for exactly the kinds the game defines", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...KINDS].sort());
  });

  it("matches each definition's layer and says whether it has a weapon", () => {
    for (const kind of KINDS) {
      expect(layerOf(kind), kind).toBe(MATRIX[kind].layer);
      // A weapon must hit something, and nothing without one may be listed.
      expect(DEFINITIONS[kind].damage > 0, kind).toBe(
        MATRIX[kind].hits.length > 0,
      );
    }
  });

  it("decides every armed attacker against every target from the table", () => {
    for (const attacker of KINDS) {
      if (DEFINITIONS[attacker].damage <= 0) continue;
      for (const target of KINDS)
        expect(
          canTarget({ kind: attacker }, { kind: target }),
          `${attacker} against ${target}`,
        ).toBe(MATRIX[attacker].hits.includes(MATRIX[target].layer));
    }
  });
});

describe("healing is not a weapon", () => {
  it("lets a Medic heal a wounded friendly aircraft in its circle", () => {
    const s = createGame();
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    spawnEntity(s, "medic", 0, tileCenter(12, 12));
    const plane = spawnEntity(s, "aircraft", 0, tileCenter(12, 13));
    plane.order = { type: "idle" };
    plane.health = 50;
    for (let i = 0; i < 10; i++) step(s);
    expect(plane.health).toBeGreaterThan(50);
  });
});
