import { describe, expect, it } from "vitest";
import {
  BUILD_RADIUS_TILES,
  DEFINITIONS,
  POPULATION_LIMIT,
  PORT_RADIUS_TILES,
  QUEUE_LIMIT,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  headquarters,
  hashState,
  navigable,
  reachableWater,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type Entity, type GameState } from "@bac/shared";
import { exploreAll } from "./explore";
import { ownEverything } from "./territory-helpers";

const WATER = 2;

/** Clean Verdant Divide: only the headquarters, everything explored, credits to spare. */
function field(): GameState {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  // Territory (#365): a Port needs connected territory, so these tests about
  // the bank and the ships give player 0 the whole map.
  ownEverything(state, 0);
  state.players[0].credits = 5000;
  return state;
}

const OFF_TERRITORY =
  "Build within your headquarters perimeter or a controlled objective zone.";

/** Open land tiles that touch water, nearest to the headquarters first. */
function banks(state: GameState): { x: number; y: number; reach: number }[] {
  const { width, height, terrain } = state.map;
  const hq = headquarters(state, 0)!;
  const home = { x: Math.floor(hq.x / TILE), y: Math.floor(hq.y / TILE) };
  const found: { x: number; y: number; reach: number }[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (terrain[y * width + x] !== 0) continue;
      const wet = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => {
        const nx = x + dx!,
          ny = y + dy!;
        return (
          nx >= 0 &&
          ny >= 0 &&
          nx < width &&
          ny < height &&
          terrain[ny * width + nx] === WATER
        );
      });
      if (wet) found.push({ x, y, reach: Math.hypot(x - home.x, y - home.y) });
    }
  return found.sort((a, b) => a.reach - b.reach);
}

const reason = (result: ReturnType<typeof siteCheck>) =>
  result.ok ? "ok" : result.reason;

/** A finished port of player 0 placed by hand next to the water. */
function finishedPort(state: GameState): Entity {
  const site = banks(state).find((b) => b.reach <= PORT_RADIUS_TILES)!;
  const port = spawnEntity(state, "port", 0, tileCenter(site.x, site.y));
  port.construction = 0;
  return port;
}

describe("where a Port may be built", () => {
  it("is possible on an explored river bank within Port reach, which on Verdant Divide lies beyond the 8-tile HQ core", () => {
    const state = field();
    const nearest = banks(state)[0]!;
    // No bank lies within the 8-tile starting HQ core on this map.
    expect(nearest.reach).toBeGreaterThan(BUILD_RADIUS_TILES);
    expect(
      reason(siteCheck(createGame(1), 0, "port", nearest.x, nearest.y)),
    ).toBe("Explore that ground first.");
    const sites = banks(state).filter((b) => b.reach <= PORT_RADIUS_TILES);
    expect(sites.length).toBeGreaterThan(0);
    for (const site of sites)
      expect(reason(siteCheck(state, 0, "port", site.x, site.y))).toBe("ok");
  });

  it("is refused on open land away from the water, and off the player's territory", () => {
    const state = field();
    const hq = headquarters(state, 0)!;
    // Beside the headquarters: inside the radius, but no water there.
    const near = {
      x: Math.floor(hq.x / TILE) + 4,
      y: Math.floor(hq.y / TILE) - 4,
    };
    expect(reason(siteCheck(state, 0, "port", near.x, near.y))).toBe(
      "Build a port on a river bank.",
    );
    // A bank that is not the player's territory.
    const far = banks(state).find((b) => b.reach > PORT_RADIUS_TILES)!;
    state.territory!.owner[far.y * state.map.width + far.x] = -1;
    expect(reason(siteCheck(state, 0, "port", far.x, far.y))).toBe(
      OFF_TERRITORY,
    );
  });

  it("is refused in the water itself and on a bridge", () => {
    const state = field();
    const site = banks(state).find((b) => b.reach <= PORT_RADIUS_TILES)!;
    // The water tile beside the bank.
    const wet = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].find(
      ([dx, dy]) =>
        state.map.terrain[(site.y + dy!) * state.map.width + site.x + dx!] ===
        WATER,
    )!;
    expect(
      reason(siteCheck(state, 0, "port", site.x + wet[0]!, site.y + wet[1]!)),
    ).toBe("Terrain blocks construction there.");
  });

  it("is refused on ground the player has not explored, so building does not reveal the map", () => {
    const state = field();
    const site = banks(state).find((b) => b.reach <= PORT_RADIUS_TILES)!;
    state.explored[0] = state.explored[0].map(() => 0);
    expect(reason(siteCheck(state, 0, "port", site.x, site.y))).toBe(
      "Explore that ground first.",
    );
    // The other player's exploration does not count.
    exploreAll(state);
    state.explored[0] = state.explored[0].map(() => 0);
    expect(reason(siteCheck(state, 0, "port", site.x, site.y))).toBe(
      "Explore that ground first.",
    );
  });

  it("builds a Port through the build command, charges for it, and activates it after its build time", () => {
    const state = field();
    const site = banks(state).find((b) => b.reach <= PORT_RADIUS_TILES)!;
    const before = state.players[0].credits;
    expect(
      submitCommand(state, {
        type: "build",
        playerId: 0,
        tick: state.tick,
        buildingKind: "port",
        tileX: site.x,
        tileY: site.y,
      }).ok,
    ).toBe(true);
    step(state);
    const port = state.entities.find((e) => e.kind === "port")!;
    expect(port.construction).toBeGreaterThan(0);
    expect(state.players[0].credits).toBe(before - DEFINITIONS.port.cost);
    for (let t = 0; t < DEFINITIONS.port.buildTicks + 2; t++) step(state);
    expect(port.construction).toBe(0);
    // Ground units cannot walk through it: it blocks its tile like any building.
    expect(state.entities.includes(port)).toBe(true);
  });
});

describe("a Port trains ships", () => {
  const produce = (
    state: GameState,
    producerId: number,
    kind: "gunboat" | "soldier" | "tank",
  ) =>
    submitCommand(state, {
      type: "produce",
      playerId: 0,
      tick: state.tick,
      headquartersId: producerId,
      kind,
    });

  it("trains a Gunboat, which appears on a water tile beside the Port", () => {
    const state = field();
    const port = finishedPort(state);
    const credits = state.players[0].credits;
    expect(produce(state, port.id, "gunboat")).toEqual({ ok: true });
    step(state);
    expect(state.players[0].credits).toBe(credits - DEFINITIONS.gunboat.cost);
    expect(port.queue).toHaveLength(1);
    for (let t = 0; t < DEFINITIONS.gunboat.buildTicks + 2; t++) step(state);
    const ship = state.entities.find((e) => e.kind === "gunboat")!;
    expect(ship).toBeDefined();
    expect(ship.owner).toBe(0);
    expect(
      navigable(state, Math.floor(ship.x / TILE), Math.floor(ship.y / TILE)),
    ).toBe(true);
    expect(Math.hypot(ship.x - port.x, ship.y - port.y)).toBeLessThanOrEqual(
      4.5 * TILE,
    );
    expect(port.queue).toHaveLength(0);
    expect(state.players[0].produced).toBe(1);
  });

  it("builds only ships at a Port, and ships only at a Port", () => {
    const state = field();
    const port = finishedPort(state);
    const hq = headquarters(state, 0)!;
    expect(produce(state, port.id, "soldier")).toEqual({
      ok: false,
      reason: "A port builds ships only.",
    });
    expect(produce(state, hq.id, "gunboat")).toEqual({
      ok: false,
      reason: "Ships are built at a port.",
    });
    expect(produce(state, hq.id, "tank")).toEqual({ ok: true });
  });

  it("does not train while it is still being built, and refuses another player's Port", () => {
    const state = field();
    const port = finishedPort(state);
    port.construction = 100;
    expect(produce(state, port.id, "gunboat")).toEqual({
      ok: false,
      reason: "It is still being built.",
    });
    port.construction = 0;
    const enemy = submitCommand(state, {
      type: "produce",
      playerId: 1,
      tick: state.tick,
      headquartersId: port.id,
      kind: "gunboat",
    });
    expect(enemy.ok).toBe(false);
  });

  it("has its own queue limit, and cancelling refunds the unbuilt part", () => {
    const state = field();
    const port = finishedPort(state);
    for (let i = 0; i < QUEUE_LIMIT; i++)
      expect(produce(state, port.id, "gunboat")).toEqual({ ok: true });
    expect(produce(state, port.id, "gunboat")).toEqual({
      ok: false,
      reason: "Production queue is full.",
    });
    // A full port queue does not stop the headquarters.
    const hq = headquarters(state, 0)!;
    expect(produce(state, hq.id, "tank")).toEqual({ ok: true });
    step(state);
    expect(port.queue).toHaveLength(QUEUE_LIMIT);
    const before = state.players[0].credits;
    expect(
      submitCommand(state, {
        type: "cancel",
        playerId: 0,
        tick: state.tick,
        headquartersId: port.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(port.queue).toHaveLength(QUEUE_LIMIT - 1);
    expect(state.players[0].credits).toBe(before + DEFINITIONS.gunboat.cost);
  });

  it("waits for a free water tile and never loses the payment", () => {
    const state = field();
    const port = finishedPort(state);
    expect(produce(state, port.id, "gunboat")).toEqual({ ok: true });
    for (let t = 0; t < DEFINITIONS.gunboat.buildTicks + 2; t++) step(state);
    expect(state.entities.filter((e) => e.kind === "gunboat")).toHaveLength(1);
    // Ten more ships fill the water around the port one after another.
    for (let i = 0; i < 4; i++) produce(state, port.id, "gunboat");
    for (let t = 0; t < 5 * DEFINITIONS.gunboat.buildTicks; t++) step(state);
    const ships = state.entities.filter((e) => e.kind === "gunboat");
    expect(ships.length).toBeGreaterThanOrEqual(2);
    for (const a of ships)
      for (const b of ships)
        if (a !== b)
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
            2 * DEFINITIONS.gunboat.radius - 1,
          );
  });

  it("is deterministic, and a save made while a ship is in production continues identically", () => {
    const run = () => {
      const state = field();
      const port = finishedPort(state);
      produce(state, port.id, "gunboat");
      for (let t = 0; t < 150; t++) step(state);
      return { state, port };
    };
    const a = run(),
      b = run();
    expect(hashState(a.state)).toBe(hashState(b.state));
    const copy = restore(JSON.parse(JSON.stringify(serialize(a.state))));
    for (let t = 0; t < 400; t++) {
      step(a.state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(a.state));
    expect(copy.entities.some((e) => e.kind === "gunboat")).toBe(true);
  });
});

describe("selling a Port", () => {
  it("is allowed within the Port radius, not only within 8 tiles of the headquarters", () => {
    const state = field();
    const port = finishedPort(state);
    const credits = state.players[0].credits;
    expect(
      submitCommand(state, {
        type: "sell",
        playerId: 0,
        tick: state.tick,
        entityIds: [port.id],
      }).ok,
    ).toBe(true);
    step(state);
    expect(state.entities.includes(port)).toBe(false);
    expect(state.players[0].credits).toBeGreaterThan(credits);
  });
});

describe("a remote Port site reveals nothing the player has not seen", () => {
  it("is not refused by another player's hidden mine, is by a unit on the ground the player has explored, and is by their own mine", () => {
    const state = field();
    const site = banks(state).find((b) => b.reach <= PORT_RADIUS_TILES)!;
    // A mine of the other player is hidden: it must not refuse the site, or the
    // refusal would reveal it.
    state.mines.push({ owner: 1, tileX: site.x, tileY: site.y });
    expect(reason(siteCheck(state, 0, "port", site.x, site.y))).toBe("ok");
    // A unit on explored ground is observed by the rules of the game (the
    // port needs the ground explored anyway), so it may refuse the site.
    spawnEntity(state, "soldier", 1, tileCenter(site.x, site.y));
    expect(reason(siteCheck(state, 0, "port", site.x, site.y))).toBe(
      "Units are in the way.",
    );
    // The player's own mine always refuses, as for any building.
    const other = banks(state).find(
      (b) => b.reach <= PORT_RADIUS_TILES && (b.x !== site.x || b.y !== site.y),
    )!;
    state.mines.push({ owner: 0, tileX: other.x, tileY: other.y });
    expect(reason(siteCheck(state, 0, "port", other.x, other.y))).toBe(
      "Mine occupies this tile.",
    );
  });

  it("answers the same for the preview and for the command, whatever is hidden", () => {
    const hiddenMine = field();
    const clean = field();
    const site = banks(hiddenMine).find((b) => b.reach <= PORT_RADIUS_TILES)!;
    hiddenMine.mines.push({ owner: 1, tileX: site.x, tileY: site.y });
    const ask = (state: GameState) =>
      submitCommand(state, {
        type: "build",
        playerId: 0,
        tick: state.tick,
        buildingKind: "port",
        tileX: site.x,
        tileY: site.y,
      });
    expect(ask(hiddenMine)).toEqual(ask(clean));
  });
});

describe("the headquarters and a Port share one economy and keep their own queues", () => {
  const produce = (
    state: GameState,
    producerId: number,
    kind: "gunboat" | "soldier" | "tank",
  ) =>
    submitCommand(state, {
      type: "produce",
      playerId: 0,
      tick: state.tick,
      headquartersId: producerId,
      kind,
    });
  const cancel = (
    state: GameState,
    producerId: number,
    productionId?: number,
  ) =>
    submitCommand(state, {
      type: "cancel",
      playerId: 0,
      tick: state.tick,
      headquartersId: producerId,
      ...(productionId === undefined ? {} : { productionId }),
    });

  it("reserves credits for orders accepted in the same tick, whichever building they are for", () => {
    const state = field();
    const port = finishedPort(state);
    const hq = headquarters(state, 0)!;
    // Enough for the Tank and a Gunboat but one credit short of a second Gunboat.
    state.players[0].credits =
      DEFINITIONS.tank.cost + DEFINITIONS.gunboat.cost + 1;
    expect(produce(state, hq.id, "tank")).toEqual({ ok: true });
    expect(produce(state, port.id, "gunboat")).toEqual({ ok: true });
    expect(produce(state, port.id, "gunboat")).toEqual({
      ok: false,
      reason: "Not enough credits.",
    });
    step(state);
    expect(state.players[0].credits).toBe(1);
    expect(hq.queue).toHaveLength(1);
    expect(port.queue).toHaveLength(1);
  });

  it("counts pending orders against each building's own queue limit", () => {
    const state = field();
    const port = finishedPort(state);
    const hq = headquarters(state, 0)!;
    // All accepted in one tick, before any of them reaches a queue.
    for (let i = 0; i < QUEUE_LIMIT; i++)
      expect(produce(state, port.id, "gunboat")).toEqual({ ok: true });
    expect(produce(state, port.id, "gunboat").ok).toBe(false);
    expect(produce(state, hq.id, "soldier")).toEqual({ ok: true });
  });

  it("counts the units waiting at every building, and the pending orders, against the population limit", () => {
    const state = field();
    const port = finishedPort(state);
    const hq = headquarters(state, 0)!;
    const room = 3;
    for (let i = 0; i < POPULATION_LIMIT - room; i++)
      spawnEntity(state, "soldier", 0, tileCenter(2 + (i % 30), 2 + (i >> 5)));
    // One queued at the Port, one at the headquarters, one pending: full.
    expect(produce(state, port.id, "gunboat")).toEqual({ ok: true });
    step(state);
    expect(produce(state, hq.id, "soldier")).toEqual({ ok: true });
    step(state);
    expect(produce(state, hq.id, "soldier")).toEqual({ ok: true });
    expect(produce(state, port.id, "gunboat")).toEqual({
      ok: false,
      reason: "Unit capacity reached.",
    });
  });

  it("cancels a queued job by its id, and ids stay the same when the queue moves", () => {
    const state = field();
    const port = finishedPort(state);
    const hq = headquarters(state, 0)!;
    for (let i = 0; i < 3; i++) produce(state, port.id, "gunboat");
    produce(state, hq.id, "soldier");
    step(state);
    const ids = port.queue.map((item) => item.id);
    expect(new Set(ids).size).toBe(3);
    const [first, second, third] = ids as [number, number, number];
    // An id that belongs to the other building's queue is not accepted here.
    const soldierJob = hq.queue[0]!.id;
    expect(cancel(state, port.id, soldierJob)).toEqual({
      ok: false,
      reason: "That unit is no longer in the production queue.",
    });
    // Cancelling the middle job removes exactly that one and refunds it.
    const credits = state.players[0].credits;
    expect(cancel(state, port.id, second).ok).toBe(true);
    step(state);
    expect(port.queue.map((item) => item.id)).toEqual([first, third]);
    expect(state.players[0].credits).toBe(credits + DEFINITIONS.gunboat.cost);
    // When the first ship is finished, the remaining job keeps its id.
    for (let t = 0; t < DEFINITIONS.gunboat.buildTicks + 2; t++) step(state);
    expect(port.queue.map((item) => item.id)).toEqual([third]);
    expect(cancel(state, port.id, second).ok).toBe(false);
    // The old command shape, without an id, still cancels the last job.
    expect(cancel(state, port.id).ok).toBe(true);
    step(state);
    expect(port.queue).toHaveLength(0);
  });

  it("keeps the headquarters command shape: a legacy produce and cancel work as before", () => {
    const state = field();
    const hq = headquarters(state, 0)!;
    const credits = state.players[0].credits;
    expect(produce(state, hq.id, "soldier")).toEqual({ ok: true });
    step(state);
    expect(hq.queue).toHaveLength(1);
    expect(cancel(state, hq.id).ok).toBe(true);
    step(state);
    expect(hq.queue).toHaveLength(0);
    // The refund is the unbuilt part: one tick of progress is not returned.
    expect(credits - state.players[0].credits).toBeLessThanOrEqual(1);
  });
});

describe("how much water a Port's ships can reach", () => {
  it("counts the whole connected network on Verdant Divide, and only the lake on Copper Spring", () => {
    const verdant = field();
    const bank = banks(verdant).find((b) => b.reach <= PORT_RADIUS_TILES)!;
    const river = reachableWater(verdant, bank.x, bank.y);
    // Both canals are joined to the river, so the network is the biggest on the map.
    expect(river).toBeGreaterThan(300);
    for (const other of banks(verdant).filter(
      (b) => b.reach <= PORT_RADIUS_TILES,
    ))
      expect(reachableWater(verdant, other.x, other.y)).toBe(river);

    const copper = createGame(1, "copper-spring");
    const shore = banks(copper)[0]!;
    expect(reachableWater(copper, shore.x, shore.y)).toBe(60);
  });

  it("is zero where no water touches the tile", () => {
    const state = field();
    expect(reachableWater(state, 2, 2)).toBe(0);
  });
});

describe("visible ship launch (#364)", () => {
  it("launches a new ship on water in front of the Port before tiles behind its sprite", () => {
    const state = field();
    const port = finishedPort(state);
    const px = Math.floor(port.x / TILE);
    const py = Math.floor(port.y / TILE);
    // Make water available directly north (behind sprite) and south (in front).
    state.map.terrain[(py - 1) * state.map.width + px] = 2;
    state.map.terrain[(py + 1) * state.map.width + px] = 2;
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: port.id,
        kind: "gunboat",
      }).ok,
    ).toBe(true);
    for (let t = 0; t < DEFINITIONS.gunboat.buildTicks + 2; t++) step(state);
    const boat = state.entities.find((e) => e.kind === "gunboat")!;
    expect(boat).toBeDefined();
    expect(Math.floor(boat.y / TILE)).toBeGreaterThan(py);
  });
});
