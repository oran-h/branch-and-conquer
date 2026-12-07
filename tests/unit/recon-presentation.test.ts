import { describe, expect, it, vi } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import {
  createGame,
  observe,
  spawnEntity,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import type { GameState } from "../../packages/shared/src/index";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
}));
vi.mock("../../apps/web/src/input/recon", () => ({
  reconOrigin: () => undefined,
  reconWaypoints: () => [],
}));

// Recon drones (#370) on screen: enemies only a recon drone sees are drawn
// above the fog on the battlefield, ships included, and on the minimap,
// only while seen; and the in-flight route is solid only as far as the
// drone can still fly.

/** Blue's recon drone in flight beside an enemy on unexplored ground. */
function pass(kind: "tank" | "gunboat", at: { x: number; y: number }) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[0].fill(0);
  const enemy = spawnEntity(state, kind, 1, tileCenter(at.x, at.y));
  enemy.order = { type: "idle" };
  const hq = state.entities.find(
    (e) => e.kind === "headquarters" && e.owner === 0,
  )!;
  submitCommand(state, {
    type: "launch-recon",
    tick: state.tick,
    playerId: 0,
    headquartersId: hq.id,
    route: [
      { tileX: at.x, tileY: at.y },
      { tileX: at.x + 4, tileY: at.y },
    ],
  });
  // Fly until the drone is right over the enemy, keeping blue's exploration
  // empty so only the drone can show it.
  for (let i = 0; i < 400 && (i === 0 || state.recons.length); i++) {
    step(state);
    state.explored[0].fill(0);
    const recon = state.recons[0];
    if (recon && Math.hypot(recon.x - enemy.x, recon.y - enemy.y) < 1500) break;
  }
  return { state, enemy };
}

/** The first water tile on the map, for a ship on open water. */
function waterTile(state: GameState) {
  const { width } = state.map;
  const index = state.map.terrain.findIndex((t, i) => {
    void i;
    return t === 2;
  });
  return { x: index % width, y: Math.floor(index / width) };
}

describe("recon contacts on the battlefield", () => {
  it("are raised above the clouds on land, on open water and under a bridge, only while seen", async () => {
    const { isReconContact, spriteDepth, CONTACT_DEPTH } =
      await import("../../apps/web/src/rendering/recon-contacts");
    const SHROUD = 9000;
    const land = pass("tank", { x: 30, y: 37 });
    const seenLand = observe(land.state, 0);
    expect(seenLand.entities.some((e) => e.id === land.enemy.id)).toBe(true);
    expect(isReconContact(seenLand, land.enemy)).toBe(true);
    const water = waterTile(createGame());
    const ship = pass("gunboat", water);
    const seenShip = observe(ship.state, 0);
    expect(seenShip.entities.some((e) => e.id === ship.enemy.id)).toBe(true);
    expect(isReconContact(seenShip, ship.enemy)).toBe(true);
    // A contact sorts above the shroud whatever its domain; a ship that is
    // not a contact keeps its low depth under bridge decks.
    for (const water of [false, true])
      expect(spriteDepth(300, { lift: 0, water, contact: true })).toBe(
        CONTACT_DEPTH + 300,
      );
    expect(
      spriteDepth(300, { lift: 0, water: true, contact: true }),
    ).toBeGreaterThan(SHROUD);
    expect(
      spriteDepth(300, { lift: 0, water: true, contact: false }),
    ).toBeLessThan(0);
    // Once explored ground covers the tile, it is an ordinary sighting.
    seenLand.explored[0]![
      Math.floor(land.enemy.y / 1000) * seenLand.map.width +
        Math.floor(land.enemy.x / 1000)
    ] = 1;
    expect(isReconContact(seenLand, land.enemy)).toBe(false);
  });
});

describe("recon contacts on the minimap", () => {
  /** A 2D context stand-in that records fill calls in order. */
  function recorder() {
    const calls: { op: string; args: number[]; style: unknown }[] = [];
    let style: unknown;
    const context = new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, key) => {
        if (key in target) return target[key];
        return (...args: number[]) => {
          calls.push({ op: String(key), args, style });
        };
      },
      set: (target, key, value) => {
        if (key === "fillStyle") style = value;
        target[key] = value;
        return true;
      },
    });
    return { context, calls };
  }

  it("draws a seen enemy over the shroud, drops it once the drone is gone, and explores nothing", async () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    const canvas = (context: unknown) => ({
      width: 0,
      height: 0,
      getContext: () => context,
      addEventListener: () => undefined,
      style: { setProperty: () => undefined },
    });
    vi.stubGlobal("document", {
      getElementById: () => ({ textContent: "", dataset: {} }),
      createElement: () => canvas(recorder().context),
    });
    const { Minimap } = await import("../../apps/web/src/ui/Minimap");
    const { SHROUD_COLOR } =
      await import("../../apps/web/src/rendering/ShroudRenderer");
    const { TEAM_COLORS } =
      await import("../../apps/web/src/art/entity-textures");
    const { state, enemy } = pass("tank", { x: 30, y: 37 });
    const explored = [...state.explored[0]];
    /** Whether the last frame painted red at the enemy after the shroud. */
    const drawnOverShroud = (now: number) => {
      const { context, calls } = recorder();
      const minimap = new Minimap(
        canvas(context) as unknown as HTMLCanvasElement,
        () => undefined,
      );
      minimap.render(observe(state, 0), now);
      let lastShroud = -1;
      calls.forEach((c, i) => {
        if (c.op === "fillRect" && c.style === SHROUD_COLOR) lastShroud = i;
      });
      const scale = 4 / 1000;
      return calls.some(
        (c, i) =>
          i > lastShroud &&
          c.op === "fillRect" &&
          c.style === TEAM_COLORS[1] &&
          Math.abs(c.args[0]! + 2 - enemy.x * scale) < 4 &&
          Math.abs(c.args[1]! + 2 - enemy.y * scale) < 4,
      );
    };
    expect(drawnOverShroud(0)).toBe(true);
    // The drone ends its pass: the enemy is back under the shroud.
    state.recons = [];
    expect(drawnOverShroud(1000)).toBe(false);
    expect(state.explored[0]).toEqual(explored);
  });
});

describe("the in-flight range warning", () => {
  it("uses the endurance left, not the full flight", async () => {
    const { MAX_FLIGHT, remainingFlight, legsInRange } =
      await import("../../apps/web/src/rendering/recons");
    // Tick 100 of a 300-tick flight: 200 ticks left, 36 of the 54 tiles.
    const recon = { endTick: 300 };
    expect(remainingFlight(recon, 100)).toBe(36000);
    expect(MAX_FLIGHT).toBe(54000);
    expect(remainingFlight(recon, 400)).toBe(0);
    // A 50-tile straight route: in range up to tile 36 with the time left,
    // although a fresh flight could reach all of it.
    const route = [
      { x: 0, y: 0 },
      { x: 50000, y: 0 },
    ];
    expect(legsInRange(route, remainingFlight(recon, 100))[0]).toBeCloseTo(
      36 / 50,
    );
    expect(legsInRange(route, MAX_FLIGHT)[0]).toBe(1);
  });
});
