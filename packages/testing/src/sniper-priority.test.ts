import { describe, expect, test } from "vitest";
import { tileCenter, DEFINITIONS } from "@bac/content";
import {
  createGame,
  spawnEntity,
  step,
  submitCommand,
  serialize,
  restore,
  hashState,
} from "@bac/simulation";
import { nearestEnemy } from "../../simulation/src/systems/combat";
import { exploreAll } from "./explore";

function fixture(owner: 0 | 1 = 0) {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const enemy = owner === 0 ? 1 : 0;
  const tower = spawnEntity(state, "sniper-tower", owner, tileCenter(15, 20));
  const near = spawnEntity(state, "soldier", enemy, tileCenter(17, 20));
  const far = spawnEntity(state, "tank", enemy, tileCenter(19, 20));
  return { state, tower, near, far };
}

describe("Sniper Tower target priority", () => {
  test("nearest by default, then prefer matching armor among eligible targets", () => {
    const { state, tower, near, far } = fixture();
    expect(
      nearestEnemy(state, tower, DEFINITIONS["sniper-tower"].weapon!.range)?.id,
    ).toBe(near.id);
    expect(
      nearestEnemy(
        state,
        tower,
        DEFINITIONS["sniper-tower"].weapon!.range,
        "heavy",
      )?.id,
    ).toBe(far.id);
    expect(
      nearestEnemy(
        state,
        tower,
        DEFINITIONS["sniper-tower"].weapon!.range,
        "light",
      )?.id,
    ).toBe(near.id);
    far.x += 20000;
    expect(
      nearestEnemy(
        state,
        tower,
        DEFINITIONS["sniper-tower"].weapon!.range,
        "heavy",
      )?.id,
    ).toBe(near.id);
  });

  test.each([0, 1] as const)(
    "player %i tower fires at the preferred armor",
    (owner) => {
      const { state, tower, far } = fixture(owner);
      expect(
        submitCommand(state, {
          type: "sniper-priority",
          playerId: owner,
          tick: state.tick,
          buildingId: tower.id,
          priority: "heavy",
        }),
      ).toEqual({ ok: true });
      step(state);
      expect(tower.sniperTargetPriority).toBe("heavy");
      expect(
        state.events.some(
          (event) =>
            event.type === "shot" &&
            event.entityId === tower.id &&
            event.hit?.targetId === far.id,
        ),
      ).toBe(true);
    },
  );

  test("an unexplored preferred target cannot displace the observed fallback", () => {
    const { state, tower, near, far } = fixture(1);
    const tile = 20 * state.map.width + 19;
    state.explored[tower.owner][tile] = 0;
    const range = DEFINITIONS["sniper-tower"].weapon!.range;
    expect(nearestEnemy(state, tower, range, "heavy")?.id).toBe(near.id);
    state.explored[tower.owner][tile] = 1;
    expect(nearestEnemy(state, tower, range, "heavy")?.id).toBe(far.id);
  });

  test("a smoke-screened preferred target cannot displace the visible fallback", () => {
    const { state, tower, near, far } = fixture();
    const range = DEFINITIONS["sniper-tower"].weapon!.range;
    expect(nearestEnemy(state, tower, range, "heavy")?.id).toBe(far.id);
    state.smokeScreens = [{ owner: 1, tileX: 21, tileY: 20, startTick: 0 }];
    expect(nearestEnemy(state, tower, range, "heavy")?.id).toBe(near.id);
  });

  test("a legacy snapshot with no priority continues with nearest targeting", () => {
    const { state, tower, near } = fixture();
    const restored = restore(serialize(state));
    expect(hashState(restored)).toBe(hashState(state));
    step(restored);
    expect(restored.events).toContainEqual(
      expect.objectContaining({
        type: "shot",
        entityId: tower.id,
        hit: expect.objectContaining({ targetId: near.id }),
      }),
    );
  });

  test.each(["structure", "all", 5, null])(
    "restore rejects priority %j",
    (priority) => {
      const { state, tower } = fixture();
      Object.assign(tower, { sniperTargetPriority: priority });
      expect(() => restore(serialize(state))).toThrow(
        "Unsupported or invalid snapshot",
      );
    },
  );

  test.each([undefined, null, 5, "structure"])(
    "restore rejects pending command priority %j",
    (priority) => {
      const { state, tower } = fixture();
      expect(
        submitCommand(state, {
          type: "sniper-priority",
          playerId: tower.owner,
          tick: state.tick + 1,
          buildingId: tower.id,
          priority: "heavy",
        }),
      ).toEqual({ ok: true });
      // JSON serialization omits the field for the missing-priority case.
      Object.assign(state.commands[0]!, { priority });
      expect(() => restore(serialize(state))).toThrow(
        "Unsupported or invalid snapshot",
      );
    },
  );

  test.each([0, 1] as const)(
    "player %i restores a pending preference and fires the same shot as live play",
    (owner) => {
      const { state, tower, far } = fixture(owner);
      expect(
        submitCommand(state, {
          type: "sniper-priority",
          playerId: owner,
          tick: state.tick,
          buildingId: tower.id,
          priority: "heavy",
        }),
      ).toEqual({ ok: true });

      const replica = restore(serialize(state));
      expect(tower.sniperTargetPriority).toBeUndefined();
      expect(hashState(replica)).toBe(hashState(state));
      step(state);
      step(replica);
      expect(hashState(replica)).toBe(hashState(state));
      expect(replica.events).toContainEqual(
        expect.objectContaining({
          type: "shot",
          entityId: tower.id,
          hit: expect.objectContaining({ targetId: far.id }),
        }),
      );
    },
  );

  test("restore preserves a pending preference if its tower has disappeared", () => {
    const { state, tower } = fixture();
    expect(
      submitCommand(state, {
        type: "sniper-priority",
        playerId: tower.owner,
        tick: state.tick,
        buildingId: tower.id,
        priority: "light",
      }),
    ).toEqual({ ok: true });
    state.entities = state.entities.filter((entity) => entity.id !== tower.id);
    const replica = restore(serialize(state));
    expect(replica.commands).toEqual(state.commands);
    step(state);
    step(replica);
    expect(hashState(replica)).toBe(hashState(state));
  });

  test("command validates ownership, value, and kind", () => {
    const { state, tower } = fixture();
    const command = {
      type: "sniper-priority" as const,
      playerId: 0 as const,
      tick: state.tick,
      buildingId: tower.id,
      priority: "heavy" as const,
    };
    const before = serialize(state);
    for (const invalid of [
      { ...command, priority: "all" },
      { ...command, playerId: 1 },
      { ...command, buildingId: state.entities[0]!.id },
    ]) {
      expect(submitCommand(state, invalid).ok).toBe(false);
      expect(serialize(state)).toBe(before);
    }
    expect(submitCommand(state, command)).toEqual({ ok: true });
  });
});
