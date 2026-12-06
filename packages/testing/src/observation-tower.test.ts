import { describe, expect, it } from "vitest";
import type {
  EntityKind,
  GameState,
  PlayerId,
  UnitDefinition,
} from "@bac/shared";
import { DEFINITIONS, hasWeapon, validateDefinitions } from "@bac/content";
import {
  createGame,
  hashState,
  headquarters,
  revealVision,
  siteCheck,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE } from "@bac/shared";
import { ownEverything } from "./territory-helpers";

// The Observation Tower (#351): an unarmed building that, once finished,
// explores a wide circle around it through ordinary vision.

const TOWER = DEFINITIONS["observation-tower"];

const withKind = (kind: EntityKind, change: Partial<UnitDefinition>) => ({
  ...DEFINITIONS,
  [kind]: { ...DEFINITIONS[kind], ...change },
});

/** A match where `owner` owns the ground and can afford anything, unexplored. */
function match(owner: PlayerId) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  ownEverything(state, owner);
  state.players[owner].credits = 100_000;
  return state;
}

/** The first legal tower site in front of the owner's headquarters. */
function site(state: GameState, owner: PlayerId) {
  const hq = headquarters(state, owner)!;
  const sign = owner === 0 ? 1 : -1;
  const hx = Math.floor(hq.x / TILE),
    hy = Math.floor(hq.y / TILE);
  for (let d = 4; d < 12; d++)
    for (const dy of [0, -1, 1, -2, 2]) {
      const tileX = hx + sign * d,
        tileY = hy + dy;
      if (siteCheck(state, owner, "observation-tower", tileX, tileY).ok)
        return { tileX, tileY };
    }
  throw new Error("no site");
}

/** Tiles whose centre lies within `radius` of the tile centre (tx, ty). */
function circle(state: GameState, tx: number, ty: number, radius: number) {
  const { width, height } = state.map;
  const tiles: number[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = (x - tx) * TILE,
        dy = (y - ty) * TILE;
      if (dx * dx + dy * dy <= radius * radius) tiles.push(y * width + x);
    }
  return tiles;
}

function build(state: GameState, owner: PlayerId) {
  const { tileX, tileY } = site(state, owner);
  expect(
    submitCommand(state, {
      type: "build",
      playerId: owner,
      tick: state.tick,
      buildingKind: "observation-tower",
      tileX,
      tileY,
    }),
  ).toEqual({ ok: true });
  step(state);
  const tower = state.entities.find((e) => e.kind === "observation-tower")!;
  return { tower, tileX, tileY };
}

describe("the Observation Tower's definition (#351)", () => {
  it("is an unarmed building that sees far once built, and refuses a construction sight that makes no sense", () => {
    expect(TOWER.category).toBe("building");
    expect(TOWER.weapon).toBeUndefined();
    expect(hasWeapon("observation-tower")).toBe(false);
    expect(TOWER.vision).toBeGreaterThan(DEFINITIONS["sniper-tower"].vision);
    expect(TOWER.constructionVision).toBeLessThan(TOWER.vision);
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
    for (const constructionVision of [0, 1.5, TOWER.vision])
      expect(() =>
        validateDefinitions(
          withKind("observation-tower", { constructionVision }),
        ),
      ).toThrow("Invalid observation-tower.constructionVision");
    expect(() =>
      validateDefinitions(withKind("soldier", { constructionVision: 100 })),
    ).toThrow("Invalid soldier.constructionVision");
  });
});

describe("what an Observation Tower reveals (#351)", () => {
  it.each([0, 1] as const)(
    "explores only a site's short circle while built, then its whole circle for its owner only (owner %i)",
    (owner) => {
      const state = match(owner);
      const enemy = (1 - owner) as PlayerId;
      const { tower, tileX, tileY } = build(state, owner);
      const wide = circle(state, tileX, tileY, TOWER.vision);
      const short = circle(state, tileX, tileY, TOWER.constructionVision!);
      expect(tower.construction).toBeGreaterThan(0);
      const explored = () => state.explored[owner]!;
      expect(short.every((i) => explored()[i] === 1)).toBe(true);
      const beyondShort = wide.filter((i) => !short.includes(i));
      // Some of the wide circle is still dark while it is being built.
      const darkBefore = beyondShort.filter((i) => explored()[i] === 0);
      expect(darkBefore.length).toBeGreaterThan(50);
      const enemyBefore = [...state.explored[enemy]!];
      while (tower.construction > 0) step(state);
      step(state);
      expect(wide.every((i) => explored()[i] === 1)).toBe(true);
      // The enemy learns nothing from it.
      expect(darkBefore.filter((i) => state.explored[enemy]![i] === 1)).toEqual(
        darkBefore.filter((i) => enemyBefore[i] === 1),
      );
    },
  );

  it("hides nothing again once destroyed", () => {
    const state = match(0);
    const { tower, tileX, tileY } = build(state, 0);
    while (tower.construction > 0) step(state);
    step(state);
    const wide = circle(state, tileX, tileY, TOWER.vision);
    tower.health = 0;
    for (let i = 0; i < 20; i++) step(state);
    expect(state.entities).not.toContain(tower);
    revealVision(state);
    expect(wide.every((i) => state.explored[0]![i] === 1)).toBe(true);
  });

  it("replays to the same state", () => {
    const run = () => {
      const state = match(0);
      const { tower } = build(state, 0);
      while (tower.construction > 0) step(state);
      for (let i = 0; i < 100; i++) step(state);
      return hashState(state);
    };
    expect(run()).toBe(run());
  });
});
