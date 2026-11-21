import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import type { BattleEvent, EntityKind } from "@bac/shared";
import { createGame, spawnEntity } from "@bac/simulation";
import { altitudeOf } from "../../../apps/web/src/art/presentation";
import {
  shooterLiftOf,
  targetLiftOf,
} from "../../../apps/web/src/rendering/shot-height";

const SPOT = tileCenter(10, 8);

type Hit = NonNullable<BattleEvent["hit"]>;

const shot = (hit?: Hit): BattleEvent => ({
  tick: 0,
  type: "shot",
  entityId: 1,
  owner: 0,
  from: tileCenter(6, 8),
  to: SPOT,
  hit,
});

const hit = (shooterKind: EntityKind, targetKind: EntityKind): Hit => ({
  shooterKind,
  targetId: 2,
  targetKind,
  shield: "none",
});

/** A red Harvester with a red Aircraft hovering at exactly the same spot. */
function overlap() {
  const state = createGame();
  state.entities = [];
  // The Aircraft comes first, so a guess by "nearest enemy" lands on it: the
  // case where the old code drew a ground shot's tracer up at the flyer.
  const plane = spawnEntity(state, "aircraft", 1, SPOT);
  const harvester = spawnEntity(state, "harvester", 1, SPOT);
  return { entities: state.entities, harvester, plane };
}

const lift = altitudeOf("aircraft");

describe("where a tracer ends", () => {
  it("meets the ground target a shot actually hit, even with a flyer at the same spot", () => {
    const { entities } = overlap();
    const kinds = new Map<number, EntityKind>();
    // The recorded target is the Harvester, so the end is not lifted.
    expect(
      targetLiftOf(shot(hit("soldier", "harvester")), kinds, entities, true),
    ).toBe(0);
  });

  it("meets the flyer when the flyer is what the shot hit", () => {
    const { entities } = overlap();
    expect(
      targetLiftOf(shot(hit("soldier", "aircraft")), new Map(), entities, true),
    ).toBe(lift);
    expect(lift).toBeGreaterThan(0);
  });

  it("falls back to the nearest enemy for shots with no recorded hit (older snapshots, Fog-redacted)", () => {
    // Nothing recorded: the nearest enemy decides, so a lone flyer is found.
    // (Two enemies at one spot are ambiguous, which is why the recorded hit
    // is preferred whenever it exists.)
    const state = createGame();
    state.entities = [];
    spawnEntity(state, "aircraft", 1, SPOT);
    spawnEntity(state, "harvester", 1, tileCenter(30, 20));
    expect(targetLiftOf(shot(), new Map(), state.entities, true)).toBe(lift);
    // With no flyer alive there is nothing to lift, so nothing is searched.
    expect(targetLiftOf(shot(), new Map(), state.entities, false)).toBe(0);
    // No enemy at all is safe.
    expect(targetLiftOf(shot(), new Map(), [], true)).toBe(0);
  });

  it("lifts a destruction effect for a flyer and not for a ground unit", () => {
    const { harvester, plane } = overlap();
    const kinds = new Map<number, EntityKind>([
      [harvester.id, "harvester"],
      [plane.id, "aircraft"],
    ]);
    const destroyed = (id: number): BattleEvent => ({
      tick: 0,
      type: "destroyed",
      entityId: id,
      owner: 1,
      from: SPOT,
      to: SPOT,
    });
    expect(targetLiftOf(destroyed(plane.id), kinds, [], false)).toBe(lift);
    expect(targetLiftOf(destroyed(harvester.id), kinds, [], false)).toBe(0);
    expect(targetLiftOf(destroyed(999), kinds, [], false)).toBe(0);
  });

  it("starts from a flyer's body when a flyer fired, using the recorded shooter first", () => {
    const kinds = new Map<number, EntityKind>([[1, "soldier"]]);
    // A recorded shooter wins over what the id map remembers.
    expect(shooterLiftOf(shot(hit("aircraft", "harvester")), kinds)).toBe(lift);
    expect(shooterLiftOf(shot(hit("soldier", "harvester")), kinds)).toBe(0);
    // Without a recorded hit it uses the id map.
    expect(shooterLiftOf(shot(), new Map([[1, "aircraft"]]))).toBe(lift);
    expect(shooterLiftOf(shot(), new Map())).toBe(0);
  });
});
