import { describe, expect, it } from "vitest";
import {
  AIRSTRIKE_COST,
  airstrikeDuration,
  DEFINITIONS,
  tileCenter,
} from "@bac/content";
import {
  ELEVATION_PLAIN,
  TILE,
  type AirstrikeFlight,
  type GameState,
  type PlayerId,
} from "@bac/shared";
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
import {
  shootDownStrikePlane,
  strikePlanePoint,
} from "../../simulation/src/systems/interception";
import { exploreAll } from "./explore";

/**
 * The plane of an airstrike is a virtual bomber whose position decides the
 * Iron Dome's range check and is saved in the interception event, so it sits
 * on the integer grid positions use (1,000 units per tile). The rule:
 * red's x is the exact x rounded to the nearest unit and blue's x is the
 * mirror of red's at the same age. The exact column advances one per six
 * ticks, so most ages have a fractional exact x.
 */

const RANGE = DEFINITIONS["iron-dome"].weapon!.range;
/** Ages not divisible by six, with exact x at a third or two thirds of a unit. */
const AGES = [1, 2, 4, 5, 7, 100, 101, 103, 199, 301];
/** The ages above at which the plane is over the map, so a dome can see and shoot it. */
const OVER_MAP = AGES.filter((age) => age >= 100);
const OWNERS: PlayerId[] = [0, 1];

const strikeOf = (owner: PlayerId): AirstrikeFlight => ({
  owner,
  headquartersId: 1,
  tileX: 30,
  tileY: 20,
  startTick: 0,
});

/** The exact x of red's plane, worked out independently of the code. */
const exactRedX = (age: number) => (age * TILE) / 6 - 1.5 * TILE;

function flatGame(): GameState {
  const state: GameState = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.elevation = Array<number>(state.map.width * state.map.height).fill(
    ELEVATION_PLAIN,
  );
  return state;
}

/**
 * Whether the other side's dome, `dx` world units from the plane along its row
 * (towards the middle of the map), shoots the plane down at `age`. Also returns
 * the event the shot recorded.
 */
function shoots(owner: PlayerId, age: number, dx: number) {
  const state = flatGame();
  const strike = strikeOf(owner);
  const plane = strikePlanePoint(state, strike, age);
  // The dome is placed from the rule worked out here, not from the code under
  // test, so a plane point that differs from the rule changes the distance.
  const ruleX =
    owner === 0
      ? Math.round(exactRedX(age))
      : state.map.width * TILE - Math.round(exactRedX(age));
  const towardsMiddle = owner === 0 ? 1 : -1;
  const dome = spawnEntity(state, "iron-dome", owner === 0 ? 1 : 0, {
    x: ruleX + towardsMiddle * dx,
    y: plane.y,
  });
  const shot = shootDownStrikePlane(state, strike, age);
  return {
    shot,
    event: state.events.find((e) => e.type === "airstrike-intercepted"),
    dome,
    plane,
  };
}

describe("the strike plane's authoritative position is on the integer grid", () => {
  it("is an integer in both flight directions at ages not divisible by six", () => {
    const state = flatGame();
    for (const owner of OWNERS)
      for (const age of AGES) {
        const { x, y } = strikePlanePoint(state, strikeOf(owner), age);
        expect(Number.isInteger(x), `owner ${owner} age ${age}`).toBe(true);
        expect(Number.isInteger(y), `owner ${owner} age ${age}`).toBe(true);
      }
  });

  it("is red's exact x rounded to the nearest unit, and blue's is its mirror", () => {
    const state = flatGame();
    const width = state.map.width * TILE;
    for (const age of AGES) {
      const exact = exactRedX(age);
      // The fractions are thirds, so the exact x is never a tie.
      expect(Math.abs(exact - Math.floor(exact) - 0.5)).toBeGreaterThan(0.1);
      const red = strikePlanePoint(state, strikeOf(0), age);
      const blue = strikePlanePoint(state, strikeOf(1), age);
      expect(red.x, `red age ${age}`).toBe(Math.round(exact));
      expect(red.x + blue.x, `mirror age ${age}`).toBe(width);
      expect(blue.y).toBe(red.y);
    }
  });

  it("is exact at ages divisible by six, where nothing is rounded", () => {
    const state = flatGame();
    for (const age of [6, 60, 120, 300])
      expect(strikePlanePoint(state, strikeOf(0), age).x).toBe(exactRedX(age));
  });
});

describe("the range decision and the event use that integer point", () => {
  it("shoots at exactly the range and not one unit further, for both owners and every age", () => {
    for (const owner of OWNERS)
      for (const age of OVER_MAP) {
        expect(shoots(owner, age, RANGE).shot, `${owner} ${age} at`).toBe(true);
        expect(shoots(owner, age, RANGE + 1).shot, `${owner} ${age} +1`).toBe(
          false,
        );
      }
  });

  it("decides red's and blue's mirrored cases identically", () => {
    // Same age, same distance: the mirror image of a case gives the same answer.
    for (const age of OVER_MAP)
      for (const dx of [RANGE - 1, RANGE, RANGE + 1])
        expect(shoots(0, age, dx).shot, `age ${age} dx ${dx}`).toBe(
          shoots(1, age, dx).shot,
        );
  });

  it("records the plane's integer point in the interception event", () => {
    for (const owner of OWNERS)
      for (const age of OVER_MAP) {
        const { event, plane, dome } = shoots(owner, age, 4000);
        expect(event, `${owner} ${age}`).toBeDefined();
        expect(event!.to).toEqual(plane);
        expect(Number.isInteger(event!.to.x)).toBe(true);
        expect(Number.isInteger(event!.to.y)).toBe(true);
        expect(event!.from).toEqual({ x: dome.x, y: dome.y });
      }
  });
});

describe("a snapshot taken before the interception continues identically", () => {
  /** A real strike by red, with a blue dome on its path, ordered through the command. */
  function pass(): GameState {
    const s = flatGame();
    spawnEntity(s, "iron-dome", 1, tileCenter(30, 12));
    s.players[0].credits = AIRSTRIKE_COST;
    expect(
      submitCommand(s, {
        type: "airstrike",
        tick: s.tick,
        playerId: 0,
        headquartersId: headquarters(s, 0)!.id,
        tileX: 40,
        tileY: 12,
      }).ok,
    ).toBe(true);
    return s;
  }

  it("matches an unbroken run, tick by tick, through the interception", () => {
    const whole = pass();
    // Find the tick of the interception, then snapshot a few ticks earlier.
    let at = -1;
    for (let i = 0; i < airstrikeDuration(whole.map.width); i++) {
      step(whole);
      if (whole.events.some((e) => e.type === "airstrike-intercepted")) {
        at = whole.tick;
        break;
      }
    }
    expect(at).toBeGreaterThan(8);

    const live = pass();
    for (let i = 0; i < at - 8; i++) step(live);
    const copy = restore(serialize(live));
    expect(hashState(copy)).toBe(hashState(live));
    // An event stays in `events` for several ticks, so count each one once.
    const seen = new Map<string, { x: number; y: number }>();
    for (let i = 0; i < 20; i++) {
      step(live);
      step(copy);
      expect(hashState(copy), `tick ${live.tick}`).toBe(hashState(live));
      for (const e of copy.events)
        if (e.type === "airstrike-intercepted")
          seen.set(`${e.tick}:${e.entityId}`, e.to);
    }
    expect(seen.size).toBe(1);
    const [point] = [...seen.values()];
    expect(Number.isInteger(point!.x)).toBe(true);
    expect(Number.isInteger(point!.y)).toBe(true);
    expect(live.airstrikes[0]?.downedAge).toBeGreaterThan(0);
    expect(copy.airstrikes[0]?.downedAge).toBe(live.airstrikes[0]?.downedAge);
  });
});
