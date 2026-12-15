import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  MINE_DAMAGE,
  UNIT_KINDS,
  domainOf,
  tileCenter,
} from "@bac/content";
import { canStand, createGame, spawnEntity, step } from "@bac/simulation";
import type { GameState, PlayerId, UnitKind } from "@bac/shared";

const SHIPS = UNIT_KINDS.filter((kind) => domainOf(kind) === "water");
const OWNERS = [0, 1] as const satisfies readonly PlayerId[];

/**
 * A real Verdant Divide bridge tile: land units cross it and ships sail under
 * it. The one furthest from both headquarters is used, so no base defence
 * reaches the units standing on it.
 */
function bridgeTile(state: GameState): { x: number; y: number } {
  const hqs = state.entities.filter((e) => e.kind === "headquarters");
  let best: { x: number; y: number; distance: number } | undefined;
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < state.map.width; x++) {
      if (!canStand(state, "ground", x, y) || !canStand(state, "water", x, y))
        continue;
      const { x: cx, y: cy } = tileCenter(x, y);
      const distance = Math.min(
        ...hqs.map((hq) => Math.hypot(hq.x - cx, hq.y - cy)),
      );
      if (!best || distance > best.distance) best = { x, y, distance };
    }
  if (!best) throw new Error("Verdant Divide has no bridge tile");
  return best;
}

/** A Verdant Divide match with a mine owned by `owner` on a bridge tile. */
function minedBridge(owner: PlayerId) {
  const state = createGame(2026, "verdant-divide");
  const tile = bridgeTile(state);
  state.mines.push({ owner, tileX: tile.x, tileY: tile.y });
  const enemy: PlayerId = owner === 0 ? 1 : 0;
  const place = (kind: UnitKind) =>
    spawnEntity(state, kind, enemy, tileCenter(tile.x, tile.y));
  const mine = { owner, tileX: tile.x, tileY: tile.y };
  return { state, place, mine };
}

describe("mines on bridge tiles ignore ships sailing underneath", () => {
  it("knows every ship kind", () => {
    expect(SHIPS).toEqual(
      expect.arrayContaining(["gunboat", "jet-ski", "warship"]),
    );
    for (const kind of SHIPS) expect(DEFINITIONS[kind].domain).toBe("water");
  });

  describe.each(OWNERS)("mine owned by player %s", (owner) => {
    it("stays armed under an enemy Gunboat, which takes no damage", () => {
      const { state, place, mine } = minedBridge(owner);
      const gunboat = place("gunboat");
      const health = gunboat.health;
      step(state);
      expect(state.mines).toContainEqual(mine);
      expect(gunboat.health).toBe(health);
    });

    it.each(SHIPS)("stays armed under an enemy %s", (kind) => {
      const { state, place, mine } = minedBridge(owner);
      const ship = place(kind);
      const health = ship.health;
      step(state);
      expect(state.mines).toContainEqual(mine);
      expect(ship.health).toBe(health);
    });

    it.each(["tank", "soldier"] as const)(
      "still detonates under an enemy %s crossing the bridge",
      (kind) => {
        const { state, place, mine } = minedBridge(owner);
        const unit = place(kind);
        const health = unit.health;
        step(state);
        expect(state.mines).not.toContainEqual(mine);
        expect(unit.health).toBe(health - MINE_DAMAGE);
      },
    );

    it.each(SHIPS)(
      "detonates for a land unit above an enemy %s, leaving the ship unhurt",
      (kind) => {
        const { state, place, mine } = minedBridge(owner);
        // The ship is spawned first, so a ship-blind check would hit it.
        const ship = place(kind);
        const tank = place("tank");
        const shipHealth = ship.health;
        const tankHealth = tank.health;
        step(state);
        expect(state.mines).not.toContainEqual(mine);
        expect(ship.health).toBe(shipHealth);
        expect(tank.health).toBe(tankHealth - MINE_DAMAGE);
      },
    );
  });
});
