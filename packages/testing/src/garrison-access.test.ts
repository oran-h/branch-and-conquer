import { expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import { TERRAIN_ROCK } from "@bac/shared";
import { createGame, spawnEntity, serialize, restore } from "@bac/simulation";
import {
  garrisonAdmission,
  planGarrisonExits,
} from "../../simulation/src/systems/garrison-access";

function fixture() {
  const state = createGame();
  state.entities = [];
  state.map.terrain.fill(0);
  // The terrain no longer has bridge tiles, so it has no bridge spans
  // either (#594); otherwise a snapshot of it is refused on restore.
  state.bridges = [];
  state.map.elevation?.fill(0);
  state.trenches = [];
  const units = [0, 1, 2].map((i) =>
    spawnEntity(state, "soldier", 0, tileCenter(20 + i, 20)),
  );
  return { state, units };
}

it.each([0, 1] as const)(
  "rechecks capacity and hostile occupancy at arrival for player %s",
  (owner) => {
    const { state, units } = fixture();
    for (const unit of units) unit.owner = owner;
    const seats = { owner: null, capacity: 3, occupants: [] };
    const before = serialize(state);
    expect(
      garrisonAdmission(
        state,
        seats,
        owner,
        units.map((u) => u.id),
      ).ok,
    ).toBe(true);
    expect(serialize(state)).toBe(before);
    // A previous arrival fills two seats before this order's two units arrive.
    const fourth = spawnEntity(state, "soldier", owner, tileCenter(25, 20));
    state.entities = state.entities.filter(
      (e) => e !== units[0] && e !== fourth,
    );
    const occupied = { owner, capacity: 3, occupants: [units[0]!, fourth] };
    expect(
      garrisonAdmission(state, occupied, owner, [units[1]!.id, units[2]!.id])
        .ok,
    ).toBe(false);
    expect(garrisonAdmission(state, occupied, owner, [units[1]!.id]).ok).toBe(
      true,
    );
    expect(
      garrisonAdmission(
        state,
        { ...occupied, owner: owner === 0 ? 1 : 0 },
        owner,
        [units[1]!.id],
      ).ok,
    ).toBe(false);
  },
);

it("refuses mixed ownership, unsupported units and duplicate IDs without altering orders", () => {
  const { state, units } = fixture();
  const enemy = spawnEntity(state, "soldier", 1, tileCenter(25, 20));
  const tank = spawnEntity(state, "tank", 0, tileCenter(27, 20));
  const before = serialize(state);
  for (const ids of [
    [],
    null,
    [units[0]!.id, enemy.id],
    [tank.id],
    [units[0]!.id, units[0]!.id],
    [999999],
    ["3"],
  ])
    expect(
      garrisonAdmission(
        state,
        { owner: null, capacity: 3, occupants: [] },
        0,
        ids,
      ).ok,
    ).toBe(false);
  expect(serialize(state)).toBe(before);
});

it("does not teleport through a blocked doorway and can exit once a blocker moves", () => {
  const { state, units } = fixture();
  state.entities = [];
  const blocker = spawnEntity(state, "tank", 1, tileCenter(19, 20));
  const exits = [{ tileX: 19, tileY: 20 }];
  const before = serialize(state);
  expect(planGarrisonExits(state, units, exits)).toEqual([]);
  expect(serialize(state)).toBe(before);
  blocker.x += 4000;
  // One doorway must not place several people at the same point.
  expect(planGarrisonExits(state, units, [...exits, ...exits])).toEqual([
    { entityId: units[0]!.id, destination: tileCenter(19, 20) },
  ]);
});

it("rejects terrain, structure, foreign-trench and out-of-map exits", () => {
  const { state, units } = fixture();
  state.entities = [];
  state.map.terrain[20 * state.map.width + 19] = TERRAIN_ROCK;
  spawnEntity(state, "turret", 1, tileCenter(22, 20));
  state.trenches.push({ owner: 1, tileX: 18, tileY: 20 });
  expect(
    planGarrisonExits(state, units, [
      { tileX: 19, tileY: 20 },
      { tileX: 22, tileY: 20 },
      { tileX: 18, tileY: 20 },
      { tileX: -1, tileY: 20 },
      { tileX: 20.5, tileY: 20 },
    ]),
  ).toEqual([]);
});

it("plans distinct exits deterministically without changing saved unit health or cooldowns", () => {
  const { state, units } = fixture();
  const transport = spawnEntity(
    state,
    "troop-transport",
    0,
    tileCenter(20, 20),
  );
  // Use today's supported passenger snapshot to exercise the planner with
  // restored entities, without inventing the pending garrison save contract.
  state.entities = [transport];
  for (const unit of units) {
    unit.health -= 10;
    unit.weapon!.nextAttack = 50;
  }
  transport.passengers = units;
  const exits = [
    { tileX: 19, tileY: 20 },
    { tileX: 21, tileY: 20 },
    { tileX: 20, tileY: 19 },
  ];
  const before = serialize(state);
  const planned = planGarrisonExits(state, units, exits);
  expect(planned).toHaveLength(3);
  expect(new Set(planned.map((p) => JSON.stringify(p.destination))).size).toBe(
    3,
  );
  const copy = restore(before);
  expect(
    planGarrisonExits(
      copy,
      [...copy.entities[0]!.passengers!].reverse(),
      [...exits].reverse(),
    ),
  ).toEqual(planned);
  expect(serialize(state)).toBe(before);
});
