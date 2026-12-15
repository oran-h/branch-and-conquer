import { describe, expect, it } from "vitest";
import {
  AIRSTRIKE_COST,
  AIRSTRIKE_DAMAGE,
  DEFINITIONS,
  aircraftColumn,
  airstrikeDrops,
  airstrikeDuration,
  tileCenter,
} from "@bac/content";
import {
  TILE,
  type BattleEvent,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  airstrikeAvailability,
  createGame,
  effectiveAttackRange,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

/**
 * Ordering rules for an Iron Dome against an airstrike, which are recorded in
 * docs/architecture.md: within a tick the dome shoots first and the plane then
 * releases nothing from that tick on, but every missile it had already released
 * still lands. The first ready dome in entity order takes the shot and its
 * reload is shared with its shots at Aircraft.
 */

const DOME = DEFINITIONS["iron-dome"];
const ROW = 10;

function emptyGame(): GameState {
  const s = createGame();
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return s;
}

function order(s: GameState, owner: PlayerId, tileX: number): void {
  s.players[owner].credits = AIRSTRIKE_COST;
  expect(
    submitCommand(s, {
      type: "airstrike",
      tick: s.tick,
      playerId: owner,
      headquartersId: headquarters(s, owner)!.id,
      tileX,
      tileY: ROW,
    }).ok,
  ).toBe(true);
}

/**
 * A strike by `owner` aimed at `strikeX`, one dome of the other player on each
 * of `domeXs`, and a Harvester of the defender under each of the three tiles.
 */
function scenario(owner: PlayerId, strikeX: number, domeXs: number[]) {
  const s = emptyGame();
  const defender: PlayerId = owner === 0 ? 1 : 0;
  const domes = domeXs.map((x) =>
    spawnEntity(s, "iron-dome", defender, tileCenter(x, ROW)),
  );
  const drops = airstrikeDrops(
    { owner, headquartersId: 0, tileX: strikeX, tileY: ROW, startTick: 0 },
    s.map.width,
  );
  const targets = drops.map((drop) => {
    const harvester = spawnEntity(
      s,
      "harvester",
      defender,
      tileCenter(drop.tileX, ROW),
    );
    harvester.order = { type: "idle" };
    return harvester;
  });
  order(s, owner, strikeX);
  return { s, domes, drops, targets, defender };
}

interface Pass {
  /** Tiles hit by a missile, in order of landing. */
  impacts: number[];
  intercepts: BattleEvent[];
  /** Every shot fired during the pass (events are only kept for 40 ticks). */
  shots: BattleEvent[];
  /** Age at which the plane was shot down, if it was. */
  downedAge?: number;
  startTick: number;
  /** The tick on which the strike record was gone. */
  endTick: number;
}

/** Steps through a whole pass, reporting what the battle recorded. */
function playPass(s: GameState): Pass {
  const seen = new Set<string>();
  const pass: Pass = {
    impacts: [],
    intercepts: [],
    shots: [],
    startTick: -1,
    endTick: -1,
  };
  for (let i = 0; i < airstrikeDuration(s.map.width) + 10; i++) {
    step(s);
    const flight = s.airstrikes[0];
    if (flight && pass.startTick < 0) pass.startTick = flight.startTick;
    if (!flight && pass.startTick >= 0 && pass.endTick < 0)
      pass.endTick = s.tick;
    for (const e of s.events) {
      const key = `${e.type}:${e.tick}:${e.entityId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (e.type === "airstrike-impact")
        pass.impacts.push(Math.floor(e.to.x / TILE));
      if (e.type === "shot") pass.shots.push(e);
      if (e.type === "airstrike-intercepted") {
        pass.intercepts.push(e);
        pass.downedAge = e.tick + 1 - pass.startTick;
      }
    }
  }
  return pass;
}

/**
 * The first age at which the plane is inside a dome's range, found by walking
 * the plane along its row. It does not use the dome code, so the tests below
 * check the implementation against this independent calculation. The range is
 * the shared one every weapon uses (`effectiveAttackRange`), so a dome that
 * stands on higher ground than its row's plane reaches further, as the real
 * map's elevation dictates.
 */
function firstInRange(
  s: GameState,
  owner: PlayerId,
  domeX: number,
): number | undefined {
  const { width } = s.map;
  const dome = {
    x: (domeX + 0.5) * TILE,
    y: (ROW + 0.5) * TILE,
    owner: ownerOf(owner),
  };
  for (let age = 1; age <= airstrikeDuration(width); age++) {
    const x = aircraftColumn(owner, width, age) * TILE;
    // The plane cannot be shot while it is off the map.
    if (x < 0 || x >= width * TILE) continue;
    const plane = { x, y: dome.y };
    if (
      Math.abs(dome.x - x) <=
      effectiveAttackRange(s, dome, plane, DOME.weapon!.range)
    )
      return age;
  }
  return undefined;
}

/** The dome's owner is the defender: the other player. */
const ownerOf = (striker: PlayerId): PlayerId => (striker === 0 ? 1 : 0);

/**
 * Owner 0 flies west to east and aims at tile 20: its missiles are released
 * over tiles 19, 20 and 21 at ages 126, 132 and 138. Owner 1 flies east to
 * west and aims at tile 50: tiles 51, 50 and 49 at ages 132, 138 and 144. The
 * dome tiles run from "engages long before the first release" to "engages
 * after the last one".
 */
const CASES: [owner: PlayerId, strikeX: number, domeX: number][] = [
  [0, 20, 17],
  [0, 20, 25],
  [0, 20, 26],
  [0, 20, 27],
  [0, 20, 28],
  [1, 50, 57],
  [1, 50, 45],
  [1, 50, 44],
  [1, 50, 43],
  [1, 50, 42],
];

describe("an interception before, between and after the releases", () => {
  const releasedCounts = new Set<number>();

  it.each(CASES)(
    "player %s's strike at tile %s against a dome on tile %s",
    (owner, strikeX, domeX) => {
      const { s, drops, targets } = scenario(owner, strikeX, [domeX]);
      const engaged = firstInRange(s, owner, domeX);
      expect(engaged).toBeDefined();
      const pass = playPass(s);
      // The dome shoots the moment the plane is in range: exactly once.
      expect(pass.intercepts).toHaveLength(1);
      expect(pass.downedAge).toBe(engaged);
      // Only a missile released strictly before that age was ever released,
      // and the missiles land in the order they were released.
      const released = drops.filter((d) => d.releaseAge < engaged!);
      releasedCounts.add(released.length);
      expect(pass.impacts).toEqual(released.map((d) => d.tileX));
      // Exactly the tiles a released missile reached were hit.
      targets.forEach((harvester, i) => {
        expect(harvester.maxHealth - harvester.health).toBe(
          released.includes(drops[i]!) ? AIRSTRIKE_DAMAGE : 0,
        );
      });
      // The record stays for the whole pass whether or not the plane was shot
      // down, so a dome never shortens its owner's wait for another strike.
      expect(pass.endTick).toBe(
        pass.startTick + airstrikeDuration(s.map.width),
      );
    },
  );

  it("covers a pass with no, some and all of the missiles released", () => {
    // Runs after the table above, which fills this in.
    expect([...releasedCounts].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe("same-tick order", () => {
  it("shoots before the release on its own tick, so that missile is never released", () => {
    // A dome on tile 26 has the plane in range at age 132, the very age the
    // second missile would be released: that one is not released, the first is.
    const { s, drops, targets } = scenario(0, 20, [26]);
    const pass = playPass(s);
    expect(drops.map((d) => d.releaseAge)).toEqual([126, 132, 138]);
    expect(pass.downedAge).toBe(132);
    expect(pass.impacts).toEqual([19]);
    expect(targets.map((h) => h.maxHealth - h.health)).toEqual([
      AIRSTRIKE_DAMAGE,
      0,
      0,
    ]);
  });

  it("lands a released missile on the tick the plane is shot down", () => {
    // Dome on tile 27: shot at age 138. The first missile (released at 126)
    // lands at 136 and the second (132) at 142, both after the shot or on it.
    const { s, drops } = scenario(0, 20, [27]);
    const pass = playPass(s);
    expect(pass.downedAge).toBe(138);
    expect(drops.filter((d) => d.releaseAge < 138)).toHaveLength(2);
    expect(pass.impacts).toEqual([19, 20]);
  });
});

describe("calling the next strike", () => {
  /** Ticks after the strike was ordered until its owner may order another. */
  function waitForNextStrike(domes: number[]): number {
    const { s } = scenario(0, 20, domes);
    const startTick = s.airstrikes[0]?.startTick ?? s.tick;
    for (let i = 0; i < airstrikeDuration(s.map.width) + 10; i++) {
      step(s);
      s.players[0].credits = AIRSTRIKE_COST;
      if (airstrikeAvailability(s, 0, headquarters(s, 0)!.id).ok)
        return s.tick - startTick;
    }
    return -1;
  }

  it("is available after the same wait with or without a dome, wherever it stands", () => {
    // No dome, a dome that shoots before any missile is released, one that
    // shoots between releases, and one that shoots after the last release (the
    // case that used to give the attacker an earlier strike).
    const none = waitForNextStrike([]);
    expect(none).toBeGreaterThan(0);
    for (const domes of [[17], [25], [27], [28], [30]])
      expect(waitForNextStrike(domes)).toBe(none);
  });
});

describe("the strike while missiles are still falling", () => {
  it("stays for the whole pass, refusing a second strike until it ends", () => {
    const { s } = scenario(0, 20, [27]);
    let state = "plane flying";
    for (let i = 0; i < 400 && state !== "missiles falling"; i++) {
      step(s);
      if (s.airstrikes[0]?.downedAge !== undefined) state = "missiles falling";
    }
    expect(state).toBe("missiles falling");
    // The plane is down but missiles are still in the air.
    expect(s.airstrikes).toHaveLength(1);
    const startTick = s.airstrikes[0]!.startTick;
    s.players[0].credits = AIRSTRIKE_COST;
    expect(airstrikeAvailability(s, 0, headquarters(s, 0)!.id)).toEqual({
      ok: false,
      reason: "An aircraft is already on its pass.",
    });
    // The plane cannot be shot down a second time while the missiles fall.
    const first = s.events.find((e) => e.type === "airstrike-intercepted")!;
    const later: BattleEvent[] = [];
    const duration = airstrikeDuration(s.map.width);
    while (s.tick + 1 - startTick < duration) {
      step(s);
      later.push(
        ...s.events.filter(
          (e) => e.type === "airstrike-intercepted" && e.tick > first.tick,
        ),
      );
      // Even after the last released missile has landed the owner still waits.
      s.players[0].credits = AIRSTRIKE_COST;
      if (s.tick + 1 - startTick < duration)
        expect(airstrikeAvailability(s, 0, headquarters(s, 0)!.id).ok).toBe(
          false,
        );
    }
    expect(later).toEqual([]);
    step(s);
    expect(s.airstrikes).toHaveLength(0);
    s.players[0].credits = AIRSTRIKE_COST;
    expect(airstrikeAvailability(s, 0, headquarters(s, 0)!.id).ok).toBe(true);
  });
});

function advance(s: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(s);
}

describe("choosing between domes", () => {
  it("lets the first ready dome in entity order take the shot", () => {
    const { s, domes } = scenario(0, 20, [17, 18]);
    const pass = playPass(s);
    expect(pass.intercepts).toHaveLength(1);
    expect(pass.intercepts[0]!.entityId).toBe(domes[0]!.id);
    // The second dome kept its reload free and never fired.
    expect(domes[0]!.weapon!.nextAttack).toBe(
      pass.intercepts[0]!.tick + DOME.weapon!.cooldown,
    );
    expect(domes[1]!.weapon!.nextAttack).toBe(0);
  });

  it("skips a dome that is still reloading", () => {
    const { s, domes } = scenario(0, 20, [17, 18]);
    domes[0]!.weapon!.nextAttack = 100_000;
    const pass = playPass(s);
    expect(pass.intercepts).toHaveLength(1);
    expect(pass.intercepts[0]!.entityId).toBe(domes[1]!.id);
    expect(domes[0]!.weapon!.nextAttack).toBe(100_000);
  });

  it("does nothing when every dome in range is reloading", () => {
    const { s, domes, targets } = scenario(0, 20, [17, 18]);
    for (const d of domes) d.weapon!.nextAttack = 100_000;
    const pass = playPass(s);
    expect(pass.intercepts).toHaveLength(0);
    expect(pass.impacts).toEqual([19, 20, 21]);
    expect(
      targets.every((h) => h.maxHealth - h.health === AIRSTRIKE_DAMAGE),
    ).toBe(true);
  });

  it("shares one reload between its shot at an Aircraft and at a plane", () => {
    // The dome on tile 9 has the plane in range from age 30. First it shoots an
    // Aircraft next to it, which starts the reload, so the plane is only shot
    // once that reload has ended.
    const { s, domes } = scenario(0, 20, [9]);
    const aircraft = spawnEntity(s, "aircraft", 0, tileCenter(13, ROW));
    aircraft.order = { type: "idle" };
    const pass = playPass(s);
    const shotAt = pass.shots.find((e) => e.entityId === domes[0]!.id)?.tick;
    expect(shotAt).toBeGreaterThan(0);
    expect(pass.intercepts).toHaveLength(1);
    // Ready again `cooldown` ticks after the shot at the Aircraft; the age is
    // one more than the tick.
    expect(pass.downedAge).toBe(
      shotAt! + DOME.weapon!.cooldown + 1 - pass.startTick,
    );
    expect(aircraft.health).toBeLessThanOrEqual(0);
  });
});

describe("snapshots", () => {
  function untilAge(s: GameState, age: number, startTick = 0): void {
    while (s.tick + 1 - startTick < age) step(s);
  }

  it("continues identically from a snapshot taken before the shot, with missiles to follow", () => {
    const { s } = scenario(0, 20, [27]);
    untilAge(s, 137);
    const restored = restore(serialize(s));
    expect(hashState(restored)).toBe(hashState(s));
    const a = playPass(s),
      b = playPass(restored);
    expect(b.impacts).toEqual(a.impacts);
    expect(a.impacts).toEqual([19, 20]);
    expect(hashState(restored)).toBe(hashState(s));
  });

  it("continues identically from a snapshot taken after the shot while missiles are falling", () => {
    const { s } = scenario(0, 20, [27]);
    let steps = 0;
    while (s.airstrikes[0]?.downedAge === undefined && steps++ < 400) step(s);
    expect(s.airstrikes[0]!.downedAge).toBe(138);
    const restored = restore(serialize(s));
    // The age the plane was shot down at is saved and restored.
    expect(restored.airstrikes[0]!.downedAge).toBe(138);
    expect(hashState(restored)).toBe(hashState(s));
    const a = playPass(s),
      b = playPass(restored);
    expect(b.impacts).toEqual(a.impacts);
    expect(a.impacts).toEqual([19, 20]);
    expect(hashState(restored)).toBe(hashState(s));
  });

  it("restores a snapshot made before the Iron Dome, which has no downedAge", () => {
    const { s } = scenario(0, 20, []);
    advance(s, 60);
    const snapshot = JSON.parse(serialize(s));
    expect(snapshot.airstrikes).toHaveLength(1);
    expect("downedAge" in snapshot.airstrikes[0]).toBe(false);
    const restored = restore(JSON.stringify(snapshot));
    expect(restored.airstrikes[0]!.downedAge).toBeUndefined();
    // With no dome, all three missiles land as before.
    expect(playPass(restored).impacts).toEqual([19, 20, 21]);
  });

  describe("refuses a malformed downedAge", () => {
    function downedSnapshot() {
      const { s } = scenario(0, 20, [27]);
      let steps = 0;
      while (s.airstrikes[0]?.downedAge === undefined && steps++ < 400) step(s);
      const snapshot = JSON.parse(serialize(s));
      return { snapshot, tick: s.tick, startTick: s.airstrikes[0]!.startTick };
    }
    const mutate = (value: unknown) => {
      const { snapshot } = downedSnapshot();
      snapshot.airstrikes[0].downedAge = value;
      return JSON.stringify(snapshot);
    };

    it.each([
      ["a fraction", 1.5],
      ["zero", 0],
      ["a negative age", -3],
      ["text", "138"],
      ["null", null],
      ["a value beyond the pass", 1_000_000],
    ])("%s", (_name, value) => {
      expect(() => restore(mutate(value))).toThrow(
        "Invalid airstrike interception",
      );
    });

    it("an age that has not happened yet", () => {
      const { snapshot, tick, startTick } = downedSnapshot();
      snapshot.airstrikes[0].downedAge = tick - startTick + 1;
      expect(() => restore(JSON.stringify(snapshot))).toThrow(
        "Invalid airstrike interception",
      );
    });

    it("accepts the age the plane really was shot down at", () => {
      const { snapshot } = downedSnapshot();
      expect(() => restore(JSON.stringify(snapshot))).not.toThrow();
    });
  });
});
