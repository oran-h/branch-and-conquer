import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  PORT_RADIUS_TILES,
  SELL_REFUND_RATIO,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  headquarters,
  restore,
  sellSummary,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import {
  sellButtonText,
  sellMessage,
} from "../../../apps/web/src/ui/sell-text";
import { exploreAll } from "./explore";
import { ownEverything } from "./territory-helpers";

// Selling a producer refunds its production queue like Cancel would (#518).

/** Verdant Divide with only the headquarters: no income disturbs the credits. */
function field(): GameState {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  state.players[0].credits = 5000;
  state.players[1].credits = 5000;
  return state;
}

/** A finished Port of `owner` on the legal site nearest its headquarters. */
function finishedPort(state: GameState, owner: PlayerId): Entity {
  // Territory (#365): a Port and a sale need the owner's connected territory,
  // and no bank lies in the starting territory on this map.
  ownEverything(state, owner);
  const hq = headquarters(state, owner)!;
  const hx = Math.floor(hq.x / TILE);
  const hy = Math.floor(hq.y / TILE);
  for (let r = 0; r <= PORT_RADIUS_TILES; r++)
    for (let y = hy - r; y <= hy + r; y++)
      for (let x = hx - r; x <= hx + r; x++) {
        if (Math.max(Math.abs(x - hx), Math.abs(y - hy)) !== r) continue;
        if (!siteCheck(state, owner, "port", x, y).ok) continue;
        const port = spawnEntity(state, "port", owner, tileCenter(x, y));
        port.construction = 0;
        return port;
      }
  throw new Error("no Port site");
}

/** Queues three Gunboats and runs until the first one is a third built. */
function portWithShips(owner: PlayerId) {
  const state = field();
  const port = finishedPort(state, owner);
  for (let i = 0; i < 3; i++)
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: owner,
        tick: state.tick,
        headquartersId: port.id,
        kind: "gunboat",
      }),
    ).toEqual({ ok: true });
  for (let t = 0; t < 100; t++) step(state);
  expect(port.queue).toHaveLength(3);
  expect(port.queue[0]!.remaining).toBeLessThan(port.queue[0]!.total);
  return { state, port };
}

/** Credits gained by selling `ids` in the next tick. */
function sellGain(state: GameState, owner: PlayerId, ids: number[]): number {
  const before = state.players[owner].credits;
  expect(
    submitCommand(state, {
      type: "sell",
      playerId: owner,
      tick: state.tick,
      entityIds: ids,
    }),
  ).toEqual({ ok: true });
  step(state);
  return state.players[owner].credits - before;
}

/** Credits gained by cancelling every queued item of `port`, in a copy. */
function cancelGain(state: GameState, owner: PlayerId, port: Entity): number {
  const twin = restore(serialize(state));
  const before = twin.players[owner].credits;
  for (const item of port.queue)
    expect(
      submitCommand(twin, {
        type: "cancel",
        playerId: owner,
        tick: twin.tick,
        headquartersId: port.id,
        productionId: item.id,
      }),
    ).toEqual({ ok: true });
  step(twin);
  expect(twin.entities.find((e) => e.id === port.id)!.queue).toHaveLength(0);
  return twin.players[owner].credits - before;
}

/** The Port's own refund, written independently of the implementation. */
const buildingShare = (port: Entity) =>
  Math.floor(
    (DEFINITIONS.port.cost * SELL_REFUND_RATIO * (port.health + port.shield)) /
      (DEFINITIONS.port.health + DEFINITIONS.port.shield),
  );

describe("selling a Port with ships in its queue (#518)", () => {
  it.each([0, 1] as const)(
    "player %i gets the Port's refund plus what Cancel returns for every queued ship",
    (owner) => {
      const { state, port } = portWithShips(owner);
      const queued = cancelGain(state, owner, port);
      expect(queued).toBeGreaterThan(DEFINITIONS.gunboat.cost * 2);
      const expected = buildingShare(port) + queued;
      expect(sellSummary(state, owner, [port.id]).refund).toBe(expected);
      expect(sellGain(state, owner, [port.id])).toBe(expected);
      expect(state.entities.some((e) => e.id === port.id)).toBe(false);
    },
  );

  it("scales only the Port's own share by its remaining health", () => {
    const { state, port } = portWithShips(0);
    port.health = Math.floor(port.maxHealth / 3);
    const queued = cancelGain(state, 0, port);
    const expected = buildingShare(port) + queued;
    expect(buildingShare(port)).toBeLessThan(
      DEFINITIONS.port.cost * SELL_REFUND_RATIO,
    );
    expect(sellGain(state, 0, [port.id])).toBe(expected);
  });

  it("adds the queue once when the Port is sold together with a ship", () => {
    const { state, port } = portWithShips(0);
    // Within the unit sell radius of the headquarters; water does not matter.
    const hq = headquarters(state, 0)!;
    const ship = spawnEntity(state, "gunboat", 0, {
      x: hq.x + 2 * TILE,
      y: hq.y,
    });
    ship.order = { type: "idle" };
    const queued = cancelGain(state, 0, port);
    const shipShare = Math.floor(DEFINITIONS.gunboat.cost * SELL_REFUND_RATIO);
    const expected = buildingShare(port) + queued + shipShare;
    expect(sellSummary(state, 0, [port.id, ship.id]).refund).toBe(expected);
    expect(sellGain(state, 0, [port.id, ship.id])).toBe(expected);
  });

  it("shows the full amount on the Sell button and in the sale message", () => {
    const { state, port } = portWithShips(0);
    const expected = buildingShare(port) + cancelGain(state, 0, port);
    const summary = sellSummary(state, 0, [port.id]);
    expect(sellButtonText(state, summary)).toEqual({
      label: "Sell Port",
      refund: `◆ ${expected}`,
    });
    expect(sellMessage(state, summary)).toBe(
      `Sold Port for ${expected} credits.`,
    );
  });

  it("still returns only the Port's own refund when its queue is empty", () => {
    const state = field();
    const port = finishedPort(state, 0);
    expect(sellSummary(state, 0, [port.id]).refund).toBe(buildingShare(port));
    expect(sellGain(state, 0, [port.id])).toBe(buildingShare(port));
  });

  it("delivers none of the refunded ships after the sale", () => {
    const { state, port } = portWithShips(0);
    sellGain(state, 0, [port.id]);
    for (let t = 0; t < 3 * DEFINITIONS.gunboat.buildTicks; t++) step(state);
    expect(state.entities.some((e) => e.kind === "gunboat")).toBe(false);
  });
});
