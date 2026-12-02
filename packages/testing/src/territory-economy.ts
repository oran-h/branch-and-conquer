import {
  BATTLEFIELDS,
  FOOTPRINT,
  TERRITORY,
  tileCenter,
  type TerritoryRules,
} from "@bac/content";
import type {
  BattlefieldId,
  EntityKind,
  GameState,
  PlayerId,
} from "@bac/shared";
import {
  connectedTerritory,
  createGame,
  headquarters,
  isOwnable,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "@bac/simulation";
import { ownCorridor } from "./territory-helpers";

/**
 * Paired economic validation of the harvesting restriction (#365), as the
 * maintainer asked: the same seed, staged ground and reinforcement ticks,
 * run once with the restriction and once without it.
 *
 * The restriction matters when ground taken earlier stays enemy-owned with
 * no army on it (ownership persists), so both scenarios stage red ground
 * rather than a red army, which would simply kill the Harvesters and measure
 * the fight instead:
 *
 * - `held-ground`: red owns the ground around a neutral deposit blue wants
 *   to harvest; a blue relief arrives at tick 1800 to take it back.
 * - `cut-off`: blue owns a corridor from its headquarters to that deposit,
 *   and red owns a strip across the corridor's middle, so the deposit stays
 *   blue but is cut off until the relief reconnects it.
 *
 * Blue's home deposit starts depleted, so the contested deposit is its
 * natural next field. Harvest orders are given at tick 0, before red ground
 * is staged: command validation always uses the shipped rules, so a later
 * order to an enemy deposit would be refused in both conditions alike.
 */

export interface EconomyRow {
  scenario: "held-ground" | "cut-off";
  map: BattlefieldId;
  restriction: boolean;
  /** Crystals delivered by each side over the run. */
  income: [number, number];
  /** Blue's income while red owned the deposit's tile. */
  incomeWhileLost: number;
  /** First tick red owned the deposit's tile (0 when staged), or null. */
  lostTick: number | null;
  /** First tick red no longer owned it after lostTick, or null. */
  regainedTick: number | null;
  /** First tick after regainedTick a blue Harvester took crystals there, or null. */
  harvestAgainTick: number | null;
  /**
   * Crystals loads blue took at the deposit while red owned its tile. A
   * delivery alone does not show where or when it was loaded, so this counts
   * the pickups themselves (maintainer's diagnostic on #365).
   */
  pickupsWhileHostile: number;
  /** Ticks during which blue had no route back (sampled every 20 ticks). */
  routeBlockedTicks: number;
  /** Whether blue had a route back at the end. */
  routeBackAtEnd: boolean;
  /** cut-off only: first tick the deposit was disconnected from blue's HQ, and reconnected. */
  disconnectedTick: number | null;
  reconnectedTick: number | null;
}

// These staged deposits/corridors cover the two original maps only.
// Alpine Spring and generated maps need their own recovery fixtures.
const ECONOMY_MAPS = [
  "verdant-divide",
  "copper-spring",
] as const satisfies readonly BattlefieldId[];
type EconomyMap = (typeof ECONOMY_MAPS)[number];

/**
 * The contested deposit: the neutral field nearest the blue headquarters, so
 * losing it is a real loss (with a farther one, a closed deposit only sends
 * the Harvesters to a nearer field).
 */
const CONTESTED: Record<EconomyMap, number> = {
  "verdant-divide": 7,
  "copper-spring": 4,
};
/** Each side's home deposit. */
const HOME: Record<PlayerId, number> = { 0: 1, 1: 2 };
const RELIEF_TICK = 1800;
/** Radius, in tiles, of the red ground staged around the contested deposit. */
const HELD_RADIUS = 3;
const SAMPLE_TICKS = 20;

/**
 * Whether blue can walk from its headquarters to within `reach` tiles of
 * `target` without crossing ground red owns: a 4-neighbour search over
 * walkable tiles. Territory never blocks movement; this asks whether a way
 * back to the contested ground exists that does not pass through enemy
 * territory. With a reach, the target is the edge of red ground around it.
 */
export function routeBack(
  state: Readonly<GameState>,
  target: { x: number; y: number },
  reach = 0,
): boolean {
  const hq = headquarters(state, 0);
  if (!hq) return false;
  const { width, height } = state.map;
  const owner = state.territory?.owner;
  const start = tileOf(hq);
  const goal = target.y * width + target.x;
  const seen = new Uint8Array(width * height);
  const startIndex = start.tileY * width + start.tileX;
  seen[startIndex] = 1;
  const queue = [startIndex];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % width,
      y = Math.floor(i / width);
    if ((x - target.x) ** 2 + (y - target.y) ** 2 <= reach * reach) return true;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx,
        ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (seen[j] || owner?.[j] === 1) continue;
      // The headquarters' own footprint is where units leave from.
      const home =
        Math.abs(nx - start.tileX) <= FOOTPRINT.headquarters &&
        Math.abs(ny - start.tileY) <= FOOTPRINT.headquarters;
      if (j !== goal && !home && !walkable(state as GameState, nx, ny))
        continue;
      seen[j] = 1;
      queue.push(j);
    }
  }
  return false;
}

/** Spawns units in a small block around a tile; returns their ids. */
function spawnAt(
  state: GameState,
  owner: PlayerId,
  kinds: EntityKind[],
  tile: { x: number; y: number },
): number[] {
  return kinds.map(
    (kind, i) =>
      spawnEntity(
        state,
        kind,
        owner,
        tileCenter(tile.x + (i % 3) - 1, tile.y + Math.floor(i / 3) - 1),
      ).id,
  );
}

const repeat = (kind: EntityKind, n: number): EntityKind[] =>
  Array<EntityKind>(n).fill(kind);

function order(
  state: GameState,
  owner: PlayerId,
  type: "attack-move" | "harvest",
  ids: number[],
  target: { x: number; y: number } | number,
): void {
  if (type === "harvest")
    submitCommand(state, {
      type,
      playerId: owner,
      tick: state.tick,
      entityIds: ids,
      depositId: target as number,
    });
  else {
    const tile = target as { x: number; y: number };
    submitCommand(state, {
      type,
      playerId: owner,
      tick: state.tick,
      entityIds: ids,
      destination: tileCenter(tile.x, tile.y),
    });
  }
}

function run(
  scenario: EconomyRow["scenario"],
  map: EconomyMap,
  restriction: boolean,
  maxTicks: number,
): EconomyRow {
  const rules: TerritoryRules = {
    ...TERRITORY,
    restrictEnemyDeposits: restriction,
  };
  const state = createGame(2026, map);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const deposit = state.map.deposits.find((d) => d.id === CONTESTED[map])!;
  const tile = {
    x: Math.floor(deposit.x / 1000),
    y: Math.floor(deposit.y / 1000),
  };
  const rally = (p: PlayerId) => {
    const [x, y] = BATTLEFIELDS[map].rally[p];
    return { x, y };
  };
  const index = tile.y * state.map.width + tile.x;

  // Blue's home field is spent, so the contested deposit is the next one.
  state.map.deposits.find((d) => d.id === HOME[0])!.amount = 0;
  order(
    state,
    0,
    "harvest",
    spawnAt(state, 0, repeat("harvester", 2), rally(0)),
    deposit.id,
  );
  // Red keeps harvesting at home; its ground near the deposit has no army.
  order(
    state,
    1,
    "harvest",
    spawnAt(state, 1, repeat("harvester", 2), rally(1)),
    HOME[1],
  );
  const { width, height } = state.map;
  const owner = state.territory!.owner;
  const giveRed = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < width && y < height && isOwnable(state, x, y))
      owner[y * width + x] = 1;
  };
  let reliefTarget = tile;
  if (scenario === "held-ground") {
    for (let dy = -HELD_RADIUS; dy <= HELD_RADIUS; dy++)
      for (let dx = -HELD_RADIUS; dx <= HELD_RADIUS; dx++)
        if (dx * dx + dy * dy <= HELD_RADIUS * HELD_RADIUS)
          giveRed(tile.x + dx, tile.y + dy);
  } else {
    // Cut where the corridor leaves blue's starting territory, so no other
    // owned ground can reconnect the pocket around the cut.
    const start = [...owner];
    const path = ownCorridor(state, 0, tile.x, tile.y);
    const exit = path.findIndex(({ x, y }) => start[y * width + x] !== 0);
    reliefTarget = path[Math.min(path.length - 1, exit + 1)]!;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        giveRed(reliefTarget.x + dx, reliefTarget.y + dy);
  }

  let lostTick: number | null = null,
    regainedTick: number | null = null,
    harvestAgainTick: number | null = null,
    disconnectedTick: number | null = null,
    reconnectedTick: number | null = null,
    incomeWhileLost = 0,
    pickupsWhileHostile = 0,
    routeBlockedTicks = 0;
  // Held ground: a way back means reaching the edge of the red disc.
  const edge = scenario === "held-ground" ? HELD_RADIUS + 1 : 0;
  const redOwned = () => owner[index] === 1;
  // Staged red ground counts as lost from the start.
  if (redOwned()) lostTick = 0;
  while (state.tick < maxTicks && state.outcome === "playing") {
    if (state.tick === RELIEF_TICK)
      order(
        state,
        0,
        "attack-move",
        spawnAt(
          state,
          0,
          [...repeat("soldier", 8), ...repeat("tank", 2)],
          rally(0),
        ),
        reliefTarget,
      );
    const gatheredBefore = state.players[0].gathered;
    const hostile = redOwned();
    step(state, undefined, rules);
    const tick = state.tick;
    if (lostTick !== null && regainedTick === null)
      incomeWhileLost += state.players[0].gathered - gatheredBefore;
    if (lostTick === null && redOwned()) lostTick = tick;
    else if (lostTick !== null && regainedTick === null && !redOwned())
      regainedTick = tick;
    const pickedUp = state.events.some(
      (e) =>
        e.type === "crystal-pickup" &&
        e.owner === 0 &&
        e.tick === tick - 1 &&
        e.to.x === deposit.x &&
        e.to.y === deposit.y,
    );
    // Ownership before this step's update: the tile was hostile when loaded.
    if (pickedUp && hostile) pickupsWhileHostile++;
    if (
      regainedTick !== null &&
      harvestAgainTick === null &&
      state.events.some(
        (e) =>
          e.type === "crystal-pickup" &&
          e.owner === 0 &&
          e.tick === tick - 1 &&
          e.to.x === deposit.x &&
          e.to.y === deposit.y,
      )
    )
      harvestAgainTick = tick;
    if (scenario === "cut-off") {
      const connected = connectedTerritory(state, 0)[index] === 1;
      if (disconnectedTick === null && !connected) disconnectedTick = tick;
      else if (
        disconnectedTick !== null &&
        reconnectedTick === null &&
        connected
      )
        reconnectedTick = tick;
    }
    if (tick % SAMPLE_TICKS === 0 && !routeBack(state, tile, edge))
      routeBlockedTicks += SAMPLE_TICKS;
  }
  return {
    scenario,
    map,
    restriction,
    income: [state.players[0].gathered, state.players[1].gathered],
    incomeWhileLost,
    pickupsWhileHostile,
    lostTick,
    regainedTick,
    harvestAgainTick,
    routeBlockedTicks,
    routeBackAtEnd: routeBack(state, tile, edge),
    disconnectedTick,
    reconnectedTick,
  };
}

export function runEconomyExperiment(
  options: { maxTicks?: number } = {},
): EconomyRow[] {
  const maxTicks = options.maxTicks ?? 12000;
  const rows: EconomyRow[] = [];
  for (const scenario of ["held-ground", "cut-off"] as const)
    for (const map of ECONOMY_MAPS)
      for (const restriction of [true, false])
        rows.push(run(scenario, map, restriction, maxTicks));
  return rows;
}

export function economyTable(rows: EconomyRow[]): string {
  const header =
    "| Scenario | Map | Restriction | Income blue/red | Blue income while lost | Blue loads while hostile | Lost | Regained | Harvests again | No route back (ticks) | Route back at end | Disconnected | Reconnected |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |";
  const t = (v: number | null) => (v === null ? "—" : String(v));
  return [
    header,
    ...rows.map(
      (r) =>
        `| ${r.scenario} | ${r.map} | ${r.restriction ? "on" : "off"} | ${r.income.join(" / ")} | ${r.incomeWhileLost} | ${r.pickupsWhileHostile} | ${t(r.lostTick)} | ${t(r.regainedTick)} | ${t(r.harvestAgainTick)} | ${r.routeBlockedTicks} | ${r.routeBackAtEnd ? "yes" : "no"} | ${t(r.disconnectedTick)} | ${t(r.reconnectedTick)} |`,
    ),
  ].join("\n");
}
