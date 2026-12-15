import { expect, test } from "vitest";
import {
  DEFINITIONS,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
  tileCenter,
} from "../../packages/content/src/index";
import type { Entity, GameState } from "../../packages/shared/src/index";
import {
  besideRefinery,
  createGame,
  spawnEntity,
  step,
} from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";

const ON_THE_WAY = `Slipping into the enemy Refinery · steals ${THIEF_STEAL_PERCENT}% of their credits, up to ${THIEF_STEAL_CAP} · waits if they have none`;
const WAITING =
  "Waiting beside the enemy Refinery · steals as soon as there are credits to take";
const CURTAIN =
  "Waiting beside the enemy Refinery · the Iron Curtain protects it";

/**
 * A blue Thief ordered into a completed red Refinery, `gap` from its edge
 * (the Thief's reach is one tile, 1000).
 */
function scene(gap: number): {
  state: GameState;
  thief: Entity;
  refinery: Entity;
} {
  const state = createGame();
  // Only the two headquarters: no harvester income or units nearby.
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const refinery = spawnEntity(state, "refinery", 1, tileCenter(30, 20));
  refinery.construction = 0;
  const thief = spawnEntity(state, "thief", 0, {
    x: refinery.x - DEFINITIONS.refinery.radius - gap,
    y: refinery.y,
  });
  thief.order = { type: "infiltrate", refineryId: refinery.id };
  return { state, thief, refinery };
}

test("a Thief under an infiltrate order says what it will take (#830)", () => {
  const state = createGame();
  const thief = spawnEntity(state, "thief", 0, tileCenter(20, 20));
  thief.order = { type: "infiltrate", refineryId: 1 };
  expect(describeOrder(thief, state)).toBe(ON_THE_WAY);
  expect(describeOrder(thief, state)).toContain("40%");
  expect(describeOrder(thief, state)).toContain("up to 400");
});

test("a Thief still on its way keeps the infiltrate text (#867)", () => {
  const { state, thief } = scene(3000);
  expect(describeOrder(thief, state)).toBe(ON_THE_WAY);
});

test("a Thief beside the Refinery says it is waiting, without the victim's bank (#867)", () => {
  const { state, thief } = scene(600);
  state.players[1].credits = 0;
  expect(describeOrder(thief, state)).toBe(WAITING);
  // The same words whatever the victim holds: the text never reveals it.
  state.players[1].credits = 5000;
  expect(describeOrder(thief, state)).toBe(WAITING);
  expect(describeOrder(thief, state)).not.toMatch(/\d/);
});

test("a waiting Thief names a public Iron Curtain as the reason (#867)", () => {
  const { state, thief, refinery } = scene(600);
  refinery.ironCurtain = true;
  expect(describeOrder(thief, state)).toBe(CURTAIN);
});

test("the waiting text ends with the order or the target (#867)", () => {
  const { state, thief, refinery } = scene(600);
  // Target out of sight or gone: the state the panel reads no longer has it.
  state.entities = state.entities.filter((e) => e !== refinery);
  expect(describeOrder(thief, state)).toBe(ON_THE_WAY);
  // Order replaced.
  const other = scene(600);
  other.thief.order = { type: "idle" };
  expect(describeOrder(other.thief, other.state)).not.toContain("Waiting");
});

test("the panel and the simulation agree on where the Thief arrives (#867)", () => {
  const reach = DEFINITIONS.refinery.radius + 1000;
  const { refinery } = scene(3000);
  const at = (d: number) => ({ x: refinery.x - d, y: refinery.y });
  expect(besideRefinery(refinery, at(reach))).toBe(true);
  expect(besideRefinery(refinery, at(reach + 1))).toBe(false);
});

test("a Thief the panel calls waiting stays put, then steals exactly once (#867)", () => {
  const { state, thief } = scene(600);
  state.players[1].credits = 0;
  state.players[0].credits = 0;
  const start = { x: thief.x, y: thief.y };
  for (let i = 0; i < 40; i++) step(state);
  expect(state.entities).toContain(thief);
  expect({ x: thief.x, y: thief.y }).toEqual(start);
  expect(describeOrder(thief, state)).toBe(WAITING);

  state.players[1].credits = 750;
  step(state);
  expect(state.entities).not.toContain(thief);
  expect(state.players[1].credits).toBe(450);
  expect(state.players[0].credits).toBe(300);
  for (let i = 0; i < 20; i++) step(state);
  expect(state.players[0].credits).toBe(300);
  expect(state.events.filter((e) => e.type === "credits-stolen")).toHaveLength(
    1,
  );
});
