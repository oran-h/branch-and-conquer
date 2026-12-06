import {
  MAX_PONTOON_SPAN_TILES,
  PONTOON_BUILD_TICKS,
  PONTOON_HEALTH,
  TERRAIN_WATER,
} from "@bac/content";
import type { GameState, PontoonBridge, PontoonTile } from "@bac/shared";
import { tileElevation } from "../topography";
import { pontoonBankPassable } from "./pontoon-bank";

function validTile(tile: unknown, map: GameState["map"]): tile is PontoonTile {
  if (!tile || typeof tile !== "object" || Array.isArray(tile)) return false;
  const { tileX, tileY } = tile as Partial<PontoonTile>;
  return (
    typeof tileX === "number" &&
    Number.isSafeInteger(tileX) &&
    tileX >= 0 &&
    tileX < map.width &&
    typeof tileY === "number" &&
    Number.isSafeInteger(tileY) &&
    tileY >= 0 &&
    tileY < map.height
  );
}

export function restorePontoons(state: GameState): void {
  if (Object.hasOwn(state, "pontoonVersion")) {
    if (
      typeof state.pontoonVersion !== "number" ||
      !Number.isSafeInteger(state.pontoonVersion) ||
      state.pontoonVersion < 0
    )
      throw new Error("Invalid pontoonVersion in snapshot");
  }
  if (!Object.hasOwn(state, "pontoons") || state.pontoons === undefined) return;
  if (!Array.isArray(state.pontoons))
    throw new Error("Invalid pontoons in snapshot");
  const seenIds = new Set<number>();
  for (const p of state.pontoons as PontoonBridge[]) {
    if (!p || typeof p !== "object")
      throw new Error("Invalid pontoon entry in snapshot");
    if (
      typeof p.id !== "number" ||
      !Number.isSafeInteger(p.id) ||
      p.id <= 0 ||
      seenIds.has(p.id)
    )
      throw new Error("Invalid pontoon id in snapshot");
    seenIds.add(p.id);
    if (p.owner !== 0 && p.owner !== 1)
      throw new Error("Invalid pontoon owner in snapshot");
    if (
      !Array.isArray(p.tiles) ||
      p.tiles.length < 1 ||
      p.tiles.length > MAX_PONTOON_SPAN_TILES
    )
      throw new Error("Invalid pontoon span in snapshot");
    for (const t of p.tiles) {
      if (!validTile(t, state.map))
        throw new Error("Invalid pontoon tile in snapshot");
      if (
        state.map.terrain[t.tileY * state.map.width + t.tileX] !== TERRAIN_WATER
      )
        throw new Error("Pontoon tile must sit on water");
    }
    if (!validTile(p.nearBank, state.map) || !validTile(p.farBank, state.map))
      throw new Error("Invalid pontoon bank in snapshot");
    const first = p.tiles[0]!;
    const last = p.tiles[p.tiles.length - 1]!;
    const dx = Math.sign(
      last.tileX - first.tileX || p.farBank.tileX - p.nearBank.tileX,
    );
    const dy = Math.sign(
      last.tileY - first.tileY || p.farBank.tileY - p.nearBank.tileY,
    );
    const bankA = { tileX: first.tileX - dx, tileY: first.tileY - dy };
    const bankB = { tileX: last.tileX + dx, tileY: last.tileY + dy };
    const same = (a: PontoonTile, b: PontoonTile) =>
      a.tileX === b.tileX && a.tileY === b.tileY;
    if (
      Math.abs(dx) + Math.abs(dy) !== 1 ||
      p.tiles.some(
        (tile, index) =>
          tile.tileX !== first.tileX + index * dx ||
          tile.tileY !== first.tileY + index * dy,
      ) ||
      !(
        (same(p.nearBank, bankA) && same(p.farBank, bankB)) ||
        (same(p.nearBank, bankB) && same(p.farBank, bankA))
      ) ||
      !pontoonBankPassable(
        state.map.terrain[
          p.nearBank.tileY * state.map.width + p.nearBank.tileX
        ],
      ) ||
      !pontoonBankPassable(
        state.map.terrain[p.farBank.tileY * state.map.width + p.farBank.tileX],
      ) ||
      tileElevation(state, p.nearBank.tileX, p.nearBank.tileY) !==
        tileElevation(state, p.farBank.tileX, p.farBank.tileY)
    )
      throw new Error("Invalid pontoon geometry in snapshot");
    if (p.status !== "building" && p.status !== "active")
      throw new Error("Invalid pontoon status in snapshot");
    if (
      p.buildTicks !== PONTOON_BUILD_TICKS ||
      typeof p.progress !== "number" ||
      !Number.isSafeInteger(p.progress) ||
      p.progress < 0 ||
      p.progress > p.buildTicks
    )
      throw new Error("Invalid pontoon progress in snapshot");
    if (
      (p.status === "active" && p.progress !== p.buildTicks) ||
      (p.status === "building" && p.progress >= p.buildTicks)
    )
      throw new Error("Invalid pontoon progress in snapshot");
    if (
      p.maxHealth !== PONTOON_HEALTH ||
      typeof p.health !== "number" ||
      !Number.isSafeInteger(p.health) ||
      p.health <= 0 ||
      p.health > p.maxHealth
    )
      throw new Error("Invalid pontoon health in snapshot");
    if (typeof p.builderId !== "number" || !Number.isSafeInteger(p.builderId))
      throw new Error("Invalid pontoon builderId in snapshot");
  }
}
