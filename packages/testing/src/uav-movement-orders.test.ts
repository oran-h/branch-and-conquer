import { describe, expect, it } from "vitest";
import type { PlayerId } from "@bac/shared";
import { tileCenter } from "@bac/content";
import {
  createGame,
  distance,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

function fixture(owner: PlayerId) {
  const state = createGame(42);
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  for (const entity of state.entities) entity.queue = [];
  state.commands = [];
  const origin = tileCenter(28, 10);
  const uav = spawnEntity(state, "uav", owner, origin);
  return { state, uav, origin };
}

describe("UAV movement orders (#838)", () => {
  it.each([0, 1] as const)(
    "completes the queued waypoint before loitering for player %i",
    (owner) => {
      const { state, uav } = fixture(owner);
      const first = tileCenter(33, 10);
      const last = tileCenter(43, 10);
      for (const [destination, queued] of [
        [first, false],
        [last, true],
      ] as const)
        expect(
          submitCommand(state, {
            type: "move",
            playerId: owner,
            tick: state.tick,
            entityIds: [uav.id],
            destination,
            queued,
          }),
        ).toEqual({ ok: true });
      step(state);
      expect(uav.waypoints).toEqual([{ type: "move", destination: last }]);
      let visitedFirst = false;
      for (let tick = 0; tick < 300 && uav.order.type !== "idle"; tick++) {
        step(state);
        visitedFirst ||= distance(uav, first) < 160;
      }
      expect(visitedFirst).toBe(true);
      expect(distance(uav, last)).toBeLessThan(160);
      expect(uav.order.type).toBe("idle");
      expect(uav.waypoints).toEqual([]);
      expect(uav.uav!.loiter).toEqual(last);
      expect(uav.uav!.munitions).toBe(15);
    },
  );

  it.each([0, 1] as const)(
    "returns to the patrol origin and keeps patrolling for player %i",
    (owner) => {
      const { state, uav, origin } = fixture(owner);
      const destination = tileCenter(38, 10);
      expect(
        submitCommand(state, {
          type: "patrol",
          playerId: owner,
          tick: state.tick,
          entityIds: [uav.id],
          destination,
        }),
      ).toEqual({ ok: true });
      let visitedFarEnd = false;
      let returned = false;
      for (let tick = 0; tick < 400 && !returned; tick++) {
        step(state);
        visitedFarEnd ||= distance(uav, destination) < 500;
        returned = visitedFarEnd && distance(uav, origin) < 500;
      }
      expect(visitedFarEnd).toBe(true);
      expect(returned).toBe(true);
      expect(uav.order.type).toBe("patrol");
      expect(uav.uav!.munitions).toBe(15);
    },
  );

  it.each([0, 1] as const)(
    "continues a saved three-leg route in order and loiters only at the final point for player %i",
    (owner) => {
      const { state, uav } = fixture(owner);
      const route = [
        { type: "move", destination: tileCenter(33, 10) },
        { type: "attack-move", destination: tileCenter(33, 16) },
        { type: "move", destination: tileCenter(40, 16) },
      ] as const;
      for (const [index, leg] of route.entries())
        expect(
          submitCommand(state, {
            ...leg,
            playerId: owner,
            tick: state.tick,
            entityIds: [uav.id],
            queued: index > 0,
          }),
        ).toEqual({ ok: true });
      for (let tick = 0; tick < 20; tick++) step(state);
      expect(distance(uav, route[0].destination)).toBeGreaterThan(160);
      expect(uav.waypoints).toHaveLength(2);
      const originalLoiter = structuredClone(uav.uav!.loiter);
      const resumed = restore(serialize(state));
      expect(hashState(resumed)).toBe(hashState(state));
      let visited = 0;
      for (let tick = 0; tick < 350 && uav.order.type !== "idle"; tick++) {
        step(state);
        step(resumed);
        const next = route[visited];
        if (next && distance(uav, next.destination) < 160) visited++;
        if (visited < route.length)
          expect(uav.uav!.loiter).toEqual(originalLoiter);
        expect(resumed.entities).toEqual(state.entities);
      }
      expect(visited).toBe(3);
      expect(uav.order.type).toBe("idle");
      expect(uav.waypoints).toEqual([]);
      expect(uav.uav!.loiter).toEqual(route[2].destination);
      const landedAt = { x: uav.x, y: uav.y };
      for (let tick = 0; tick < 30; tick++) {
        step(state);
        step(resumed);
      }
      expect(distance(uav, landedAt)).toBeGreaterThan(500);
      expect(uav.uav!.loiter).toEqual(route[2].destination);
      expect(uav.uav!.munitions).toBe(15);
      expect(hashState(resumed)).toBe(hashState(state));
    },
  );

  it.each([0, 1] as const)(
    "continues a saved patrol return leg and starts another outbound leg for player %i",
    (owner) => {
      const { state, uav, origin } = fixture(owner);
      const destination = tileCenter(38, 10);
      expect(
        submitCommand(state, {
          type: "patrol",
          playerId: owner,
          tick: state.tick,
          entityIds: [uav.id],
          destination,
        }),
      ).toEqual({ ok: true });
      for (let tick = 0; tick < 200; tick++) {
        step(state);
        if (uav.order.type === "patrol" && uav.order.returning) break;
      }
      expect(uav.order).toMatchObject({ type: "patrol", returning: true });
      for (let tick = 0; tick < 10; tick++) step(state);
      const resumed = restore(serialize(state));
      expect(hashState(resumed)).toBe(hashState(state));
      let visitedOrigin = false;
      let startedAnotherLeg = false;
      for (let tick = 0; tick < 150; tick++) {
        step(state);
        step(resumed);
        visitedOrigin ||= distance(uav, origin) < 500;
        startedAnotherLeg ||=
          visitedOrigin && uav.order.type === "patrol" && !uav.order.returning;
        expect(resumed.entities).toEqual(state.entities);
      }
      expect(visitedOrigin).toBe(true);
      expect(startedAnotherLeg).toBe(true);
      expect(uav.order.type).toBe("patrol");
      expect(uav.uav!.munitions).toBe(15);
      expect(hashState(resumed)).toBe(hashState(state));
    },
  );
});
