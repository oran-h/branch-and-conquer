import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { applyCommand } from "../../simulation/src/commands/apply-command";
import { advance } from "./index";

const wall = 19;
const gap = 13;
const opening = tileCenter(wall, gap);

function scenario(owner: PlayerId = 0, blocked = true) {
  const state = createGame();
  state.entities = state.entities.filter(
    (unit) => unit.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  if (blocked)
    for (let y = 0; y < state.map.height; y++)
      if (y !== gap) state.map.terrain[y * state.map.width + wall] = 1;
  const point = (x: number, y: number) =>
    tileCenter(owner === 0 ? x : 2 * wall - x, y);
  const group = [
    spawnEntity(state, "soldier", owner, point(11, 12)),
    spawnEntity(state, "tank", owner, point(9, 14)),
    spawnEntity(state, "soldier", owner, point(12, 14)),
    spawnEntity(state, "tank", owner, point(7, 12)),
  ];
  const goal = point(27, gap);
  const farSide = (unit: Point) =>
    owner === 0 ? unit.x >= (wall + 1) * TILE : unit.x < wall * TILE;
  return { state, owner, group, goal, point, farSide };
}

function sendMove(
  state: GameState,
  group: Entity[],
  destination: Point,
  queued = false,
) {
  expect(
    submitCommand(state, {
      type: "move",
      playerId: group[0]!.owner,
      entityIds: group.map((unit) => unit.id),
      tick: state.tick,
      destination,
      queued,
    }),
  ).toEqual({ ok: true });
}

const settled = (units: Entity[]) =>
  units.every((unit) => unit.order.type === "idle");

describe("mixed movement through a narrow passage", () => {
  it.each([0, 1] as const)(
    "keeps owner %i's mixed group together through the gap and stops on separate tiles",
    (owner) => {
      const { state, group, goal, farSide } = scenario(owner);
      sendMove(state, group, goal);
      step(state);
      let heldAfterCrossing = false;
      let previous = new Map(group.map((unit) => [unit.id, unit.x]));
      for (let tick = 0; tick < 500 && !settled(group); tick++) {
        step(state);
        if (!group.every(farSide)) {
          expect(
            group.filter((unit) => farSide(unit) && unit.order.type === "idle"),
          ).toHaveLength(0);
          for (const unit of group.filter(farSide)) {
            expect(Math.abs(unit.x - opening.x)).toBeLessThan(4 * TILE);
            if (unit.x === previous.get(unit.id)) heldAfterCrossing = true;
          }
        }
        previous = new Map(group.map((unit) => [unit.id, unit.x]));
      }
      expect(heldAfterCrossing).toBe(true);
      expect(settled(group)).toBe(true);
      expect(group.every(farSide)).toBe(true);
      expect(
        group.every(
          (unit) => Math.hypot(unit.x - goal.x, unit.y - goal.y) < 2 * TILE,
        ),
      ).toBe(true);
      expect(
        new Set(
          group.map(
            (unit) =>
              `${Math.floor(unit.x / TILE)},${Math.floor(unit.y / TILE)}`,
          ),
        ).size,
      ).toBe(group.length);
      const tiles = group.map(({ x, y }) => ({ x, y }));
      advance(state, 100);
      expect(group.map(({ x, y }) => ({ x, y }))).toEqual(tiles);
    },
  );

  it("advances a regrouped Sentinel at the slower Tank's pace", () => {
    const { state, group, goal } = scenario();
    const soldier = group.find((unit) => unit.kind === "soldier")!;
    sendMove(state, group, goal);
    for (let tick = 0; tick < 500; tick++) {
      const previous = { x: soldier.x, y: soldier.y };
      step(state);
      const displacement = Math.hypot(
        soldier.x - previous.x,
        soldier.y - previous.y,
      );
      if (soldier.passageMove?.phase !== "advance" || displacement === 0)
        continue;
      expect(
        Math.abs(displacement - DEFINITIONS.tank.movement!.speed),
      ).toBeLessThanOrEqual(Math.SQRT1_2);
      return;
    }
    throw new Error("The Sentinel never advanced after regrouping");
  });

  it("forms the column when the first selected unit is already at the entrance", () => {
    const { state, group, goal, point, farSide } = scenario();
    Object.assign(group[0]!, point(18, gap));
    sendMove(state, group, goal);
    step(state);
    expect(group.every((unit) => unit.passageMove)).toBe(true);
    advance(state, 500);
    expect(group.every(farSide)).toBe(true);
    expect(settled(group)).toBe(true);
  });

  it.each([0, 1] as const)(
    "drains the passage before admitting the column when owner %i's first unit starts inside",
    (owner) => {
      const { state, group, goal, farSide } = scenario(owner);
      const occupant = group[0]!;
      Object.assign(occupant, opening);
      sendMove(state, group, goal);
      step(state);
      expect(occupant.passageMove).toMatchObject({ rank: 0, phase: "exit" });
      expect(group.slice(1).map((unit) => unit.passageMove?.phase)).toEqual([
        "entry",
        "entry",
        "entry",
      ]);
      for (let tick = 0; tick < 500 && !settled(group); tick++) {
        step(state);
        if (!farSide(occupant)) {
          expect(
            group.slice(1).every((unit) => Math.floor(unit.x / TILE) !== wall),
          ).toBe(true);
        }
        if (!group.every(farSide)) {
          expect(
            group.every(
              (unit) =>
                Math.abs(unit.x - opening.x) < 4 * TILE || !farSide(unit),
            ),
          ).toBe(true);
        }
      }
      expect(settled(group)).toBe(true);
      expect(group.every(farSide)).toBe(true);
      expect(
        group.every(
          (unit) => Math.hypot(unit.x - goal.x, unit.y - goal.y) < 2.5 * TILE,
        ),
      ).toBe(true);
      expect(
        new Set(
          group.map(
            (unit) =>
              `${Math.floor(unit.x / TILE)},${Math.floor(unit.y / TILE)}`,
          ),
        ).size,
      ).toBe(group.length);
    },
  );

  it("stops the entire group even with members inside the passage", () => {
    const { state, group, goal } = scenario();
    sendMove(state, group, goal);
    const occupiesGap = () =>
      group.some(
        ({ x, y }) =>
          Math.floor(x / TILE) === wall && Math.floor(y / TILE) === gap,
      );
    for (let ticks = 0; ticks < 300 && !occupiesGap(); ticks++) step(state);
    expect(occupiesGap()).toBe(true);
    const locations = group.map(({ x, y }) => ({ x, y }));
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        entityIds: group.map((unit) => unit.id),
        tick: state.tick,
      }),
    ).toEqual({ ok: true });
    step(state);
    expect(settled(group)).toBe(true);
    expect(group.every((unit) => !unit.passageMove)).toBe(true);
    expect(group.map(({ x, y }) => ({ x, y }))).toEqual(locations);
  });

  it("continues identically after restoring a match in the middle of the crossing", () => {
    const { state, group, goal, farSide } = scenario();
    sendMove(state, group, goal);
    advance(state, 125);
    expect(group.some(farSide)).toBe(true);
    expect(group.every(farSide)).toBe(false);
    expect(group.some((unit) => unit.movement!.path.length > 0)).toBe(true);
    group[0]!.weapon!.nextAttack = state.tick + 9;
    const resumed = restore(serialize(state));
    const legacy = restore(
      JSON.stringify({
        ...state,
        entities: state.entities.map(({ movement, weapon, ...entity }) => ({
          ...entity,
          path: movement?.path ?? [],
          pathGoal: movement?.pathGoal ?? "",
          blockedTicks: movement?.blockedTicks ?? 0,
          nextAttack: weapon?.nextAttack ?? 0,
        })),
      }),
    );
    expect(legacy).toEqual(state);
    advance(state, 340);
    advance(resumed, 340);
    advance(legacy, 340);
    expect(settled(group)).toBe(true);
    expect(hashState(resumed)).toBe(hashState(state));
    expect(legacy).toEqual(state);
  });

  it("applies a replacement order immediately and frees the rest of the group", () => {
    const { state, group, goal, point, farSide } = scenario();
    sendMove(state, group, goal);
    advance(state, 100);
    const redirected = group.find(farSide)!;
    const destination = point(22, 9);
    sendMove(state, [redirected], destination);
    step(state);
    expect(redirected.order).toEqual({ type: "move", destination });
    expect(redirected.passageMove).toBeUndefined();
    advance(state, 450);
    expect(settled(group)).toBe(true);
    expect(
      Math.hypot(redirected.x - destination.x, redirected.y - destination.y),
    ).toBeLessThan(200);
  });

  it("keeps a queued waypoint and executes it after regrouping", () => {
    const { state, group, goal, point } = scenario();
    sendMove(state, group, goal);
    advance(state, 110);
    const unit = group[0]!;
    const destination = point(25, 9);
    sendMove(state, [unit], destination, true);
    step(state);
    expect(unit.passageMove).toBeDefined();
    expect(unit.waypoints).toEqual([{ type: "move", destination }]);
    advance(state, 550);
    expect(settled(group)).toBe(true);
    expect(
      Math.hypot(unit.x - destination.x, unit.y - destination.y),
    ).toBeLessThan(200);
  });

  it("keeps ordinary open-ground movement at each unit's own pace", () => {
    const { state, group, goal } = scenario(0, false);
    const starts = group.map(({ x, y }) => ({ x, y }));
    sendMove(state, group, goal);
    step(state);
    expect(
      group.every((unit) => !unit.passageMove && unit.order.type === "move"),
    ).toBe(true);
    for (const [index, unit] of group.entries()) {
      const start = starts[index]!;
      const displacement = Math.hypot(unit.x - start.x, unit.y - start.y);
      // Each coordinate is rounded to the nearest integer world unit.
      expect(
        Math.abs(displacement - DEFINITIONS[unit.kind].movement!.speed),
      ).toBeLessThanOrEqual(Math.SQRT1_2);
    }
  });

  it.each([
    [0, "soldier"],
    [1, "soldier"],
    [0, "turret"],
    [1, "turret"],
  ] as const)(
    "only plans around observable enemy occupancy for owner %i (%s)",
    (owner, kind) => {
      const plan = (match: ReturnType<typeof scenario>) => {
        const { state, group, goal } = match;
        sendMove(state, group, goal);
        applyCommand(state, state.commands.shift()!);
        expect(group.every((unit) => unit.passageMove)).toBe(true);
        return group.map(({ order, passageMove }) => ({ order, passageMove }));
      };

      const baseline = scenario(owner);
      const plans = plan(baseline);
      const order = plans[0]!.order;
      if (order.type !== "move") throw new Error("Expected a final move slot");
      // Place a structure on a rally tile beside the route, where it changes
      // the chosen formation without blocking the throat or the clicked goal.
      const rally = plans.find(
        ({ passageMove }) => passageMove && passageMove.rally.y !== opening.y,
      )!.passageMove!.rally;
      const destination = kind === "turret" ? rally : order.destination;

      const control = scenario(owner);
      const hidden = scenario(owner);
      const enemy = owner === 0 ? 1 : 0;
      for (const match of [control, hidden])
        spawnEntity(match.state, kind, enemy, destination);
      const blocker = hidden.state.entities.at(-1)!;
      control.state.entities.pop();

      const tileX = Math.floor(blocker.x / TILE);
      const tileY = Math.floor(blocker.y / TILE);
      const tile = tileY * hidden.state.map.width + tileX;
      expect(hidden.state.explored[owner][tile]).toBe(0);
      const seesBlocker = () =>
        observe(hidden.state, owner).entities.some(
          ({ id }) => id === blocker.id,
        );
      expect(seesBlocker()).toBe(false);
      const withoutBlocker = plan(control);
      expect(plan(hidden)).toEqual(withoutBlocker);

      hidden.state.explored[owner][tile] = 1;
      expect(seesBlocker()).toBe(true);
      expect(plan(hidden)).not.toEqual(withoutBlocker);
    },
  );

  it("does not expose the other side's crossing plan through the fog", () => {
    const { state, group, goal } = scenario();
    state.explored[1].fill(1);
    sendMove(state, group, goal);
    step(state);
    expect(group.every((unit) => unit.passageMove)).toBe(true);
    const observedGroup = observe(state, 1).entities.filter((unit) =>
      group.some(({ id }) => unit.id === id),
    );
    expect(observedGroup).toHaveLength(group.length);
    expect(observedGroup.every((unit) => !unit.passageMove)).toBe(true);
  });
});
