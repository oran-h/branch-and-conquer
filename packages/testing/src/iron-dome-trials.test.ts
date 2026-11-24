import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import type { Entity, GameState } from "@bac/shared";
import { createGame, spawnEntity, step, submitCommand } from "@bac/simulation";
import { exploreAll } from "./explore";

/**
 * Headless trials of what one Iron Dome changes for a raid. They are fixtures
 * that record how the first-guess numbers (400 damage, 6 tiles, 300 credits,
 * 250 health) behave in a few set-ups. They are not tuned balance and not a
 * player test: the opponent does not build Iron Domes, so nothing
 * here says how a match plays out. The layout is the one in aircraft.test.ts:
 * the Harvester stands on tile 20 of a row and the raiders start six tiles
 * west of it. The numbers quoted in the comments are ticks (20 per second) and
 * health points measured on this revision, so a balance change should update
 * them deliberately.
 */

function emptyGame(): GameState {
  const s = exploreAll(createGame());
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return s;
}

const idle = (e: Entity): Entity => {
  e.order = { type: "idle" };
  return e;
};

const alive = (s: GameState, id: number) =>
  s.entities.some((e) => e.id === id && e.health > 0);

interface AirRaid {
  harvesterLost: number;
  harvesterDestroyed: boolean;
  raiders: { diedAt: number | null; firstShotAt: number | null }[];
}

/** `raiders` red-side Aircraft attack a Harvester that `defend` protects. */
function airRaid(
  defend: (s: GameState) => void,
  raiders = 1,
  ticks = 700,
): AirRaid {
  const s = emptyGame();
  const harvester = idle(spawnEntity(s, "harvester", 1, tileCenter(20, 12)));
  defend(s);
  const planes = Array.from({ length: raiders }, (_, i) => {
    const plane = idle(
      spawnEntity(s, "aircraft", 0, tileCenter(14, 12 + i - (raiders >> 1))),
    );
    expect(
      submitCommand(s, {
        type: "attack",
        playerId: 0,
        tick: s.tick,
        entityIds: [plane.id],
        targetId: harvester.id,
      }).ok,
    ).toBe(true);
    return plane;
  });
  const result: AirRaid = {
    harvesterLost: 0,
    harvesterDestroyed: false,
    raiders: planes.map(() => ({ diedAt: null, firstShotAt: null })),
  };
  for (let t = 0; t < ticks; t++) {
    step(s);
    for (const e of s.events) {
      const i = planes.findIndex((p) => p.id === e.entityId);
      if (
        e.type === "shot" &&
        i >= 0 &&
        result.raiders[i]!.firstShotAt === null
      )
        result.raiders[i]!.firstShotAt = e.tick;
    }
    planes.forEach((p, i) => {
      if (result.raiders[i]!.diedAt === null && !alive(s, p.id))
        result.raiders[i]!.diedAt = s.tick;
    });
  }
  const left = s.entities.find((e) => e.id === harvester.id);
  result.harvesterDestroyed = !left;
  result.harvesterLost = harvester.maxHealth - (left?.health ?? 0);
  return result;
}

const place = (
  s: GameState,
  kind: "iron-dome" | "turret" | "soldier",
  x: number,
  y = 12,
) => idle(spawnEntity(s, kind, 1, tileCenter(x, y)));

describe("one raider against a Harvester", () => {
  const undefended = airRaid(() => {});

  it("kills an undefended Harvester, the raider's first shot at tick 17", () => {
    expect(undefended.harvesterDestroyed).toBe(true);
    expect(undefended.raiders[0]!.diedAt).toBeNull();
    expect(undefended.raiders[0]!.firstShotAt).toBe(17);
  });

  it("is not stopped by two Sentinels or by a lone Turret", () => {
    for (const defend of [
      (s: GameState) => {
        place(s, "soldier", 19);
        place(s, "soldier", 21);
      },
      (s: GameState) => {
        place(s, "turret", 21);
      },
    ]) {
      const raid = airRaid(defend);
      const [raider] = raid.raiders;
      // An Attack Helicopter has 350 health and infantry rifles cannot reach
      // it, so neither defense kills it and the Harvester is destroyed.
      expect(raider!.diedAt).toBeNull();
      expect(raider!.firstShotAt).not.toBeNull();
      expect(raid.harvesterDestroyed).toBe(true);
    }
  });

  it("is destroyed by one Iron Dome before it fires, with no damage to the Harvester", () => {
    const raid = airRaid((s) => {
      place(s, "iron-dome", 21);
    });
    const [raider] = raid.raiders;
    // Dies at tick 6; an undefended raider first fires at tick 17, so the dome
    // acts 11 ticks (0.55 s) before the first shot would have been fired.
    expect(raider!.firstShotAt).toBeNull();
    expect(raider!.diedAt).not.toBeNull();
    expect(raider!.diedAt!).toBeLessThan(undefended.raiders[0]!.firstShotAt!);
    expect(raid.harvesterLost).toBe(0);
  });
});

describe("a group of raiders arriving together", () => {
  it("destroys the Harvester when a Turret guards it, but not when one Iron Dome does", () => {
    // Three raiders: the Turret loses the Harvester, while one dome loses
    // 150 of 280 health and all three raiders die by tick 66.
    const turret = airRaid((s) => place(s, "turret", 21), 3);
    const dome = airRaid((s) => place(s, "iron-dome", 21), 3);
    expect(turret.harvesterDestroyed).toBe(true);
    expect(dome.harvesterDestroyed).toBe(false);
    expect(dome.raiders.every((r) => r.diedAt !== null)).toBe(true);
    expect(dome.harvesterLost).toBeLessThan(turret.harvesterLost);
  });

  it("is overwhelmed by enough of them: five raiders (2750 credits) destroy the Harvester", () => {
    // Counterplay by numbers: the dome fires once every 30 ticks, so a larger
    // group gets shots off before it has killed them all. It still destroys
    // every raider (the last at tick 126), but the Harvester is lost.
    const raid = airRaid((s) => place(s, "iron-dome", 21), 5);
    expect(raid.raiders.every((r) => r.diedAt !== null)).toBe(true);
    expect(raid.harvesterDestroyed).toBe(true);
  });

  it("is blunted further by a second dome: three raiders deal 50 damage instead of 150", () => {
    const one = airRaid((s) => place(s, "iron-dome", 21), 3);
    const two = airRaid((s) => {
      place(s, "iron-dome", 21, 12);
      place(s, "iron-dome", 21, 13);
    }, 3);
    expect(two.harvesterLost).toBeLessThan(one.harvesterLost);
  });
});

describe("a ground raid on the dome", () => {
  /** Four Sentinels attack-move onto tile 20 against a defended building. */
  function groundRaid(defend: (s: GameState) => Entity, ticks = 1200) {
    const s = emptyGame();
    const target = defend(s);
    const raiders = [11, 12, 13, 14].map((y) => {
      const sentinel = idle(spawnEntity(s, "soldier", 0, tileCenter(12, y)));
      expect(
        submitCommand(s, {
          type: "attack-move",
          playerId: 0,
          tick: s.tick,
          entityIds: [sentinel.id],
          destination: tileCenter(20, 12),
        }).ok,
      ).toBe(true);
      return sentinel;
    });
    let targetDestroyedAt: number | null = null;
    for (let t = 0; t < ticks; t++) {
      step(s);
      if (targetDestroyedAt === null && !alive(s, target.id))
        targetDestroyedAt = s.tick;
    }
    return {
      targetDestroyedAt,
      raidersLost: raiders.filter((r) => !alive(s, r.id)).length,
    };
  }

  it("removes a lone dome in about seven seconds without losing a Sentinel", () => {
    // Four Sentinels (360 credits) destroy the dome (300 credits) at tick 151.
    const raid = groundRaid((s) => place(s, "iron-dome", 20));
    expect(raid.targetDestroyedAt).not.toBeNull();
    expect(raid.raidersLost).toBe(0);
  });

  it("still falls to the same raid with a Turret in front, and two Turrets last longer but also fall", () => {
    // A dome behind a Turret falls at tick 309 and the raid loses one Sentinel.
    // Two Turrets hold until tick 439 and destroy three of the four Sentinels.
    const guardedDome = groundRaid((s) => {
      const dome = place(s, "iron-dome", 21);
      place(s, "turret", 19);
      return dome;
    });
    const twoTurrets = groundRaid((s) => {
      const back = place(s, "turret", 21);
      place(s, "turret", 19);
      return back;
    });
    expect(guardedDome.targetDestroyedAt).not.toBeNull();
    expect(twoTurrets.targetDestroyedAt!).toBeGreaterThan(
      guardedDome.targetDestroyedAt!,
    );
    expect(twoTurrets.raidersLost).toBeGreaterThan(guardedDome.raidersLost);
  });
});
