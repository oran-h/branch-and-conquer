import { describe, expect, it } from "vitest";
import { FLAME_BURN_TICKS, tileCenter } from "@bac/content";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  nearestWalkable,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { exploreAll } from "./explore";
import { OWNERS, emptyCurtainGame, place } from "./iron-curtain-helpers";

// #915: a unit inside a Troop Transport, an infantry strongpoint or a Repair
// Depot cannot be armed for an ambush (every entry is a new order, which
// clears it), and a Repair Depot occupant cannot burn (entry clears it). A
// snapshot that says otherwise is refused, while the same valid snapshot
// without the forbidden field still restores and continues.

/** Steps until `done` holds, at most `limit` ticks. */
function until(state: GameState, done: () => boolean, limit = 2000) {
  for (let i = 0; i < limit && !done(); i++) step(state);
  expect(done()).toBe(true);
}

/** A Sentinel of `owner` aboard its own Troop Transport. */
function boarded(owner: PlayerId) {
  const state = emptyCurtainGame();
  const hq = headquarters(state, owner)!;
  const side = owner === 0 ? 1 : -1;
  const x = Math.floor(hq.x / TILE) + 5 * side;
  const y = Math.floor(hq.y / TILE);
  const transport = place(state, "troop-transport", owner, tileCenter(x, y));
  const unit = place(state, "soldier", owner, tileCenter(x, y + 2 * side));
  expect(
    submitCommand(state, {
      type: "board",
      playerId: owner,
      tick: state.tick,
      entityIds: [unit.id],
      transportId: transport.id,
    }).ok,
  ).toBe(true);
  until(
    state,
    () => transport.passengers?.some((p) => p.id === unit.id) ?? false,
  );
  return { state, unit };
}

/** A Sentinel of `owner` inside the map's first infantry strongpoint. */
function garrisoned(owner: PlayerId) {
  const state = createGame(632);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  const building = state.garrisons![0]!;
  const unit = spawnEntity(state, "soldier", owner, tileCenter(29, 5));
  expect(
    submitCommand(state, {
      type: "enter-garrison",
      playerId: owner,
      tick: state.tick,
      entityIds: [unit.id],
      garrisonId: building.id,
    }).ok,
  ).toBe(true);
  until(state, () => building.occupants.some((o) => o.id === unit.id));
  return { state, unit };
}

/** A damaged Tank of `owner` inside its own finished Repair Depot. */
function repairing(owner: PlayerId) {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  state.players[owner].credits = 5000;
  const hq = headquarters(state, owner)!;
  const [hx, hy] = [Math.floor(hq.x / TILE), Math.floor(hq.y / TILE)];
  let site: { x: number; y: number } | undefined;
  for (let r = 5; r <= 7 && !site; r++)
    for (let dy = -r; dy <= r && !site; dy++)
      for (let dx = -r; dx <= r && !site; dx++)
        if (
          Math.max(Math.abs(dx), Math.abs(dy)) === r &&
          siteCheck(state, owner, "repair-depot", hx + dx, hy + dy).ok
        )
          site = { x: hx + dx, y: hy + dy };
  const depot = spawnEntity(
    state,
    "repair-depot",
    owner,
    tileCenter(site!.x, site!.y),
  );
  depot.construction = 0;
  const at = nearestWalkable(state, { x: depot.x + 5 * TILE, y: depot.y })!;
  const unit = spawnEntity(state, "tank", owner, at);
  unit.order = { type: "idle" };
  unit.health = 50;
  expect(
    submitCommand(state, {
      type: "enter-repair-depot",
      playerId: owner,
      tick: state.tick,
      entityIds: [unit.id],
      depotId: depot.id,
    }).ok,
  ).toBe(true);
  until(state, () => depot.repairBay?.id === unit.id);
  return { state, unit };
}

/** The serialized unit `id`, wherever its container keeps it. */
function findUnit(node: unknown, id: number): Record<string, unknown> {
  const stack = [node];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== "object") continue;
    const record = value as Record<string, unknown>;
    if (record.id === id && typeof record.kind === "string") return record;
    stack.push(...Object.values(record));
  }
  throw new Error(`unit ${id} not in snapshot`);
}

/** `json` with only `field` of unit `id` set to `value`. */
function withField(json: string, id: number, field: string, value: unknown) {
  const snapshot = JSON.parse(json) as unknown;
  findUnit(snapshot, id)[field] = value;
  return JSON.stringify(snapshot);
}

/** The valid control restores and continues exactly like the original. */
function expectValidControl(state: GameState) {
  const restored = restore(serialize(state));
  step(state);
  step(restored);
  expect(hashState(restored)).toBe(hashState(state));
}

const CONTAINERS = {
  "a Troop Transport": boarded,
  "an infantry strongpoint": garrisoned,
  "a Repair Depot": repairing,
} as const;

describe("restore refuses status a contained unit cannot have (#915)", () => {
  for (const [where, contain] of Object.entries(CONTAINERS))
    it.each(OWNERS)(
      `refuses an ambush on a unit inside ${where} (owner %i)`,
      (owner) => {
        const { state, unit } = contain(owner);
        const json = serialize(state);
        expect(findUnit(JSON.parse(json), unit.id).ambush).toBeUndefined();
        expect(() => restore(json)).not.toThrow();
        const armed = withField(json, unit.id, "ambush", {
          id: 1,
          center: { x: unit.x, y: unit.y },
        });
        expect(() => restore(armed)).toThrow();
        expectValidControl(state);
      },
    );

  it.each(OWNERS)(
    "refuses a burn on a Repair Depot occupant (owner %i)",
    (owner) => {
      const { state, unit } = repairing(owner);
      const json = serialize(state);
      expect(() => restore(json)).not.toThrow();
      // A burn that would be valid on the field, so only the depot refuses it.
      const burning = withField(json, unit.id, "burn", {
        until: state.tick + FLAME_BURN_TICKS,
        nextDamage: state.tick + 1,
      });
      expect(() => restore(burning)).toThrow();
      expectValidControl(state);
    },
  );

  it.each(OWNERS)(
    "still refuses an Iron Curtain on a Repair Depot occupant (owner %i)",
    (owner) => {
      const { state, unit } = repairing(owner);
      const json = serialize(state);
      expect(() => restore(json)).not.toThrow();
      expect(() =>
        restore(withField(json, unit.id, "ironCurtain", true)),
      ).toThrow();
    },
  );
});
