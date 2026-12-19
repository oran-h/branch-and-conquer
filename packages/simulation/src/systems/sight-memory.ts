import {
  TILE,
  type EntityKind,
  type GameState,
  type PlayerId,
  type Point,
  type RememberedBuilding,
} from "@bac/shared";
import { FOOTPRINT, isBuildingKind } from "@bac/content";
import { sightOf } from "./vision";

/**
 * What each player remembers outside its current sight (#358): enemy
 * buildings where they were last seen, and every crystal field's amount as
 * last seen. Updated once per tick, right after sight (`revealVision`).
 *
 * A remembered building holds only its id, kind, owner and position, so its
 * current health, production, construction or destruction cannot leak. It
 * is forgotten once the player sees any tile of its footprint again: if the
 * building is still there it is remembered afresh, otherwise it is gone.
 */

/** Whether `player` sees any tile of a building's square footprint. */
export function footprintVisible(
  state: Readonly<GameState>,
  player: PlayerId,
  building: Point & { kind: EntityKind },
): boolean {
  const { width, height } = state.map,
    visible = sightOf(state, player);
  const tileX = Math.floor(building.x / TILE),
    tileY = Math.floor(building.y / TILE),
    half = isBuildingKind(building.kind) ? FOOTPRINT[building.kind] : 0;
  for (
    let y = Math.max(0, tileY - half);
    y <= Math.min(height - 1, tileY + half);
    y++
  )
    for (
      let x = Math.max(0, tileX - half);
      x <= Math.min(width - 1, tileX + half);
      x++
    )
      if (visible[y * width + x] === 1) return true;
  return false;
}

/** Whether `player` sees the tile containing a world point on this tick. */
export function pointVisible(
  state: Readonly<GameState>,
  player: PlayerId,
  point: Point,
): boolean {
  const { width, height } = state.map;
  const x = Math.floor(point.x / TILE),
    y = Math.floor(point.y / TILE);
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  return sightOf(state, player)[y * width + x] === 1;
}

/** Every crystal field at its current amount: a fresh memory for one player. */
export function depositMemory(state: Readonly<GameState>) {
  return state.map.deposits.map(({ id, amount }) => ({ id, amount }));
}

export function rememberSight(state: GameState): void {
  for (const player of [0, 1] as const) {
    const seen = state.rememberedBuildings[player].filter(
      (b) => !footprintVisible(state, player, b),
    );
    for (const e of state.entities)
      if (
        e.owner !== player &&
        e.health > 0 &&
        isBuildingKind(e.kind) &&
        footprintVisible(state, player, e)
      )
        seen.push({ id: e.id, kind: e.kind, owner: e.owner, x: e.x, y: e.y });
    seen.sort((a, b) => a.id - b.id);
    state.rememberedBuildings[player] = seen satisfies RememberedBuilding[];

    const deposits = state.rememberedDeposits[player];
    for (const deposit of state.map.deposits) {
      if (!pointVisible(state, player, deposit)) continue;
      const memory = deposits.find((d) => d.id === deposit.id);
      if (memory) memory.amount = deposit.amount;
      else deposits.push({ id: deposit.id, amount: deposit.amount });
    }
  }
  rememberTerritory(state);
  rememberObjectives(state);
}

/**
 * Live sight: records the owner of every Strategic Objective each player sees
 * now (or currently controls) into `rememberedObjectives`.
 */
export function rememberObjectives(state: GameState): void {
  const memory = state.rememberedObjectives;
  const objectives = state.objectives;
  const specs = state.map.objectives;
  if (!state.liveSight || !memory || !objectives || !specs) return;
  const { width } = state.map;
  for (const player of [0, 1] as const) {
    const visible = state.visible[player];
    const seen = memory[player];
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]!;
      const obj = objectives[i];
      if (!obj) continue;
      if (
        obj.owner === player ||
        visible[spec.tileY * width + spec.tileX] === 1
      ) {
        seen[spec.id] = obj.owner;
      }
    }
  }
}

/**
 * Live sight (#365): the territory owner of every tile each player sees now
 * goes into that player's `rememberedTerritory`. Run after sight and again
 * after the territory updates, so a tile seen changing owner is remembered
 * with its new owner.
 */
export function rememberTerritory(state: GameState): void {
  const memory = state.rememberedTerritory,
    territory = state.territory;
  if (!state.liveSight || !memory || !territory) return;
  for (const player of [0, 1] as const) {
    const visible = state.visible[player],
      seen = memory[player];
    for (let i = 0; i < visible.length; i++)
      if (visible[i] === 1) seen[i] = territory.owner[i] ?? -1;
  }
}
