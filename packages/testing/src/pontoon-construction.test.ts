import { describe, expect, it } from "vitest";
import {
  PONTOON_BUILD_TICKS,
  PONTOON_COST,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import { TERRAIN_RAMP } from "@bac/shared";
import {
  createGame,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

function setupRiver() {
  const state = createGame(44);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  for (let y = 14; y <= 24; y++) {
    for (let x = 14; x <= 24; x++) {
      const idx = y * state.map.width + x;
      state.map.terrain[idx] =
        x >= 18 && x <= 19 ? TERRAIN_WATER : TERRAIN_OPEN;
      if (state.map.elevation) state.map.elevation[idx] = 0;
    }
  }
  return state;
}

describe("Pontoon construction lifecycle (#684)", () => {
  it("reloads legal ramp-bank spans while building and active for both owners", () => {
    for (const owner of [0, 1] as const) {
      const state = setupRiver();
      for (const x of [17, 20])
        state.map.terrain[18 * state.map.width + x] = TERRAIN_RAMP;
      expect(() => restore(serialize(state))).not.toThrow();
      const builder = spawnEntity(
        state,
        "pontoon-bridgelayer",
        owner,
        tileCenter(owner === 0 ? 17 : 20, 18),
      );
      expect(
        submitCommand(state, {
          type: "build-pontoon",
          playerId: owner,
          tick: state.tick,
          entityIds: [builder.id],
          tileX: 18,
          tileY: 18,
        }).ok,
      ).toBe(true);
      step(state);
      expect(state.pontoons?.[0]?.status).toBe("building");
      expect(() => restore(serialize(state))).not.toThrow();
      for (let t = 0; t < PONTOON_BUILD_TICKS; t++) step(state);
      expect(state.pontoons?.[0]?.status).toBe("active");
      expect(() => restore(serialize(state))).not.toThrow();
    }
  });
  it("replaces an unfinished span when the same Bridgelayer receives another build order", () => {
    for (const owner of [0, 1] as const) {
      const state = setupRiver();
      const builder = spawnEntity(
        state,
        "pontoon-bridgelayer",
        owner,
        tileCenter(owner === 0 ? 17 : 20, 18),
      );
      const order = (tileY: number) =>
        submitCommand(state, {
          type: "build-pontoon" as const,
          playerId: owner,
          tick: state.tick,
          entityIds: [builder.id],
          tileX: 18,
          tileY,
        });
      expect(order(18).ok).toBe(true);
      step(state);
      expect(state.pontoons).toHaveLength(1);
      expect(state.pontoons![0]!.status).toBe("building");
      expect(order(22).ok).toBe(true);
      step(state);
      expect(state.pontoons?.some((p) => p.tiles[0]!.tileY === 18)).toBe(false);
      expect(builder.order).toMatchObject({ type: "build-pontoon", tileY: 22 });
      for (let t = 0; t < 300 && state.pontoons?.[0]?.status !== "active"; t++)
        step(state);
      expect(state.pontoons).toHaveLength(1);
      expect(state.pontoons![0]!.tiles[0]!.tileY).toBe(22);
      expect(state.pontoons![0]!.status).toBe("active");
      expect(builder.order.type).toBe("move");
      for (let t = 0; t < 120 && builder.order.type !== "idle"; t++)
        step(state);
      expect(builder.order.type).toBe("idle");
      const bank = state.pontoons![0]!.nearBank;
      const center = tileCenter(bank.tileX, bank.tileY);
      expect(
        Math.hypot(builder.x - center.x, builder.y - center.y),
      ).toBeGreaterThan(700);
    }
  });

  it("revalidates every naval hull before the builder reaches either bank", () => {
    for (const owner of [0, 1] as const) {
      for (const kind of ["gunboat", "jet-ski", "warship"] as const) {
        const state = setupRiver();
        const builder = spawnEntity(
          state,
          "pontoon-bridgelayer",
          owner,
          tileCenter(owner === 0 ? 14 : 23, 18),
        );
        const credits = state.players[owner].credits;
        expect(
          submitCommand(state, {
            type: "build-pontoon",
            playerId: owner,
            tick: state.tick,
            entityIds: [builder.id],
            tileX: 18,
            tileY: 18,
          }).ok,
        ).toBe(true);
        step(state);
        spawnEntity(state, kind, owner === 0 ? 1 : 0, tileCenter(18, 18));
        step(state);
        expect(builder.order.type).toBe("idle");
        expect(state.players[owner].credits).toBe(credits);
        expect(state.pontoons ?? []).toHaveLength(0);
      }
    }
  });

  it("approaches, charges credits on start, builds over PONTOON_BUILD_TICKS, and activates for both owners", () => {
    for (const owner of [0, 1] as const) {
      const state = setupRiver();
      const startCredits = state.players[owner].credits;
      const bankX = owner === 0 ? 15 : 22;
      const builder = spawnEntity(
        state,
        "pontoon-bridgelayer",
        owner,
        tileCenter(bankX, 18),
      );
      expect(
        submitCommand(state, {
          type: "build-pontoon",
          playerId: owner,
          tick: state.tick,
          entityIds: [builder.id],
          tileX: 18,
          tileY: 18,
        }).ok,
      ).toBe(true);

      for (let t = 0; t < 80 && !state.pontoons?.length; t++) step(state);
      expect(state.pontoons).toHaveLength(1);
      expect(state.pontoons![0]!.status).toBe("building");
      expect(state.players[owner].credits).toBe(startCredits - PONTOON_COST);

      for (let t = 0; t < PONTOON_BUILD_TICKS; t++) step(state);
      expect(state.pontoons![0]!.status).toBe("active");
      expect(state.pontoonVersion).toBe(1);
      expect(builder.order.type).toBe("move");
      if (builder.order.type !== "move")
        throw new Error("Expected retreat order");
      const bank = state.pontoons![0]!.nearBank;
      const center = tileCenter(bank.tileX, bank.tileY);
      expect(
        Math.hypot(
          builder.order.destination.x - center.x,
          builder.order.destination.y - center.y,
        ),
      ).toBeGreaterThan(700);
      expect(state.events.some((e) => e.type === "pontoon-built")).toBe(true);
      for (let t = 0; t < 100; t++) {
        step(state);
        if (
          state.entities.find((entity) => entity.id === builder.id)?.order
            .type === "idle"
        )
          break;
      }
      const soldier = spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(owner === 0 ? 15 : 22, 18),
      );
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [soldier.id],
          destination: tileCenter(owner === 0 ? 22 : 15, 18),
        }).ok,
      ).toBe(true);
      let crossed = false;
      for (let t = 0; t < 240; t++) {
        step(state);
        crossed ||=
          [18, 19].includes(Math.floor(soldier.x / 1000)) &&
          Math.floor(soldier.y / 1000) === 18;
      }
      expect(crossed).toBe(true);
      expect(owner === 0 ? soldier.x > 20000 : soldier.x < 17000).toBe(true);
    }
  });

  it("cancels mid-approach if invalidated and removes unfinished bridge on destruction or stop", () => {
    const state = setupRiver();
    const startCredits = state.players[0].credits;
    const builder = spawnEntity(
      state,
      "pontoon-bridgelayer",
      0,
      tileCenter(14, 18),
    );
    submitCommand(state, {
      type: "build-pontoon",
      playerId: 0,
      tick: state.tick,
      entityIds: [builder.id],
      tileX: 18,
      tileY: 18,
    });
    step(state);
    // Boat enters channel mid-approach -> order cancelled before charging credits
    const boat = spawnEntity(state, "gunboat", 1, tileCenter(18, 18));
    step(state);
    expect(builder.order.type).toBe("idle");
    expect(state.players[0].credits).toBe(startCredits);
    boat.health = 0;

    // Start at bank, then destroy builder mid-build -> unfinished pontoon removed
    const builder2 = spawnEntity(
      state,
      "pontoon-bridgelayer",
      0,
      tileCenter(17, 18),
    );
    submitCommand(state, {
      type: "build-pontoon",
      playerId: 0,
      tick: state.tick,
      entityIds: [builder2.id],
      tileX: 18,
      tileY: 18,
    });
    step(state);
    expect(state.pontoons).toHaveLength(1);
    expect(state.pontoons![0]!.status).toBe("building");
    builder2.health = 0;
    step(state);
    expect(state.pontoons).toHaveLength(0);
  });
});
