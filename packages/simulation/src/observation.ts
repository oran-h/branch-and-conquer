import type {
  BridgeSpan,
  Entity,
  GameState,
  PlayerId,
  Point,
} from "@bac/shared";
import { isBuilding, tileOf, footprintCovers } from "./buildings/occupancy";
import {
  BRIDGE_HEALTH,
  DEFINITIONS,
  FOOTPRINT,
  TERRAIN_BRIDGE,
} from "@bac/content";
import { battleDistance } from "./layers";
import { isExplored } from "./systems/vision";
import { scanActive } from "./scan";
import { inBuildArea } from "./buildings/placement";
import { isCamouflaged } from "./systems/camouflage";
import { reconSees } from "./systems/recon";
import { observedUnitUpgrade } from "./commands/unit-upgrade";
import { garrisonOccupants } from "./garrisons/state";

/** The `entityId` of an observed event whose source is on unexplored ground. */
export const HIDDEN_SOURCE = 0;

/** Whether `player` has explored the tile containing a world point. */
export function pointExplored(
  state: Readonly<GameState>,
  player: PlayerId,
  point: Point,
): boolean {
  const { tileX, tileY } = tileOf(point);
  return isExplored(state, player, tileX, tileY);
}

/** Every tile explored, kept per map so finished-match frames allocate nothing. */
const allExplored = new WeakMap<GameState["map"], number[]>();

function allExploredTiles(state: Readonly<GameState>): number[] {
  let tiles = allExplored.get(state.map);
  if (!tiles) {
    tiles = state.map.terrain.map(() => 1);
    allExplored.set(state.map, tiles);
  }
  return tiles;
}

/** The whole battlefield, unhidden, for a match that has ended. */
function revealed(state: Readonly<GameState>): GameState {
  const tiles = allExploredTiles(state);
  return { ...state, explored: [tiles, tiles] };
}

/**
 * A scan changes only what this player's observation treats as explored.
 * Combat, targeting, Artillery spotters and the opponent keep reading the
 * authoritative state, whose permanent exploration is never written here.
 */
function scanned(
  state: Readonly<GameState>,
  player: PlayerId,
): Readonly<GameState> {
  return scanActive(state, player) ? revealed(state) : state;
}

/**
 * Whether `player` can see `entity`: always for their own, otherwise when it
 * stands on an explored tile (a building on any tile of its footprint), or
 * while one of the player's recon drones (#370) has it in sight. A recon
 * drone's sight is live only: it explores nothing.
 */
export function canObserve(
  state: Readonly<GameState>,
  player: PlayerId,
  entity: Entity,
): boolean {
  if (entity.owner === player) return true;
  if (garrisonOccupants(state).some((unit) => unit.id === entity.id))
    return false;
  // A camouflaged enemy is hidden even on explored ground (#321).
  if (isCamouflaged(state, entity)) return false;
  if (entity.tunnel)
    return state.entities.some(
      (own) =>
        own.owner === player &&
        own.health > 0 &&
        !!own.tunnel &&
        battleDistance(own, entity) <= DEFINITIONS[own.kind].vision,
    );
  if (entity.kind === "tunnel-entrance") {
    const connection = state.tunnels.find((t) =>
      t.entrances.includes(entity.id),
    );
    if (connection && knownTunnel(state, player, connection)) return true;
  }
  // A recon drone (#370) sees only what is above ground: units in a tunnel
  // stay hidden from it, as from any surface sight.
  if (reconSees(state, player, entity)) return true;
  if (!isBuilding(entity)) return pointExplored(state, player, entity);
  const { tileX, tileY } = tileOf(entity),
    half = FOOTPRINT[entity.kind];
  for (let y = tileY - half; y <= tileY + half; y++)
    for (let x = tileX - half; x <= tileX + half; x++)
      if (footprintCovers(entity, x, y) && isExplored(state, player, x, y))
        return true;
  return false;
}

/**
 * Whether `player` sees a bridge span's real state (#594): like a building's
 * footprint, as soon as any of its tiles is explored. Bridge visibility is
 * decided only here, so another sight rule changes this one function.
 */
export function seesBridge(
  state: Readonly<GameState>,
  player: PlayerId,
  span: Readonly<BridgeSpan>,
): boolean {
  const explored = state.explored[player];
  return span.tiles.some((tile) => explored[tile] === 1);
}

/** Discovering either entrance reveals the shared connection and its paired exit. */
function knownTunnel(
  state: Readonly<GameState>,
  player: PlayerId,
  t: GameState["tunnels"][number],
): boolean {
  return (
    t.owner === player ||
    pointExplored(state, player, t.route[0]!) ||
    pointExplored(state, player, t.route.at(-1)!)
  );
}

/**
 * Everything `player` is allowed to know, as a game state: the opponent and
 * the screen both read this, so neither sees more than the other could.
 *
 * - Enemy entities and crystal deposits appear only on explored tiles.
 * - An enemy unit's damage upgrade shows as installing or in effect, without
 *   its real ready tick (`observedUnitUpgrade`).
 * - Mines are hidden from the other player, even on explored tiles, except
 *   inside that player's own build area. No new mine may be laid there, so
 *   this only shows mines from older snapshots, which building placement
 *   would otherwise detect.
 * - Another player's Base Blast is kept only while its headquarters is seen.
 * - Only the player's own pending commands, credits, research and exploration
 *   are kept.
 * - A bridge span (#594) shows its real health, and a collapsed span its
 *   water, only while `seesBridge`: until then it stays intact at full
 *   health in `bridges` and `map.terrain`. Its `bridge-destroyed` event
 *   follows the same rule; shots at it follow the entity event rule below.
 * - The supply crate is a public objective: its tile, landing tick and so its
 *   phase and countdown are always kept. Who holds it, and for how long, is
 *   kept only once the player has explored the crate's tile; until then a
 *   copy reports `holder: null, progress: 0`.
 * - Another player's battle events appear when they start or end on an
 *   explored tile. An end on unexplored ground is moved onto the visible end,
 *   and a hidden origin also loses its shooter id (0, never an entity id), so
 *   a shot from the shroud is seen and heard landing without revealing where
 *   it came from or what fired it. Either way the shot loses its hit
 *   details (shooter and target kind and id), drawing as a plain shot.
 *
 * While a player's map scan is active, every tile counts as explored for that
 * player's observation only: enemy entities, deposits, events and the crate's
 * holder become visible for five seconds, then the returned fog is exactly the
 * real exploration. Mines, the opponent's credits, research and commands stay
 * hidden. Nothing in the authoritative state is written, so weapons, spotters
 * and the other player's observation do not gain any vision from the scan.
 *
 * Once the match has ended, nothing is hidden any more: both players see the
 * whole battlefield, every entity, mine and event, as the result screen's
 * battlefield inspection shows it.
 *
 * The result shares unchanged objects with `state`; treat it as read-only.
 */
export function observe(
  state: Readonly<GameState>,
  player: PlayerId,
): GameState {
  if (state.outcome !== "playing") return revealed(state);
  const view = scanned(state, player);
  const hidden = {
    credits: 0,
    gathered: 0,
    lost: 0,
    produced: 0,
    nextBuildTick: 0,
    camouflage: 0,
    upgrades: {},
    // The other player's drone stock is as private as their credits.
    drones: 0,
    nextDroneTick: 0,
  };
  const players: GameState["players"] =
    player === 0 ? [state.players[0], hidden] : [hidden, state.players[1]];
  const explored: GameState["explored"] =
    player === 0 ? [view.explored[0], []] : [[], view.explored[1]];
  // The other side's events that involve one of its camouflaged units, by
  // id (a Medic healing one, say), would give it away, so they are left out
  // for as long as it stays hidden, wherever it has moved since (#321). A
  // heal from an older snapshot has no healed id: it is matched by position.
  const camouflaged = state.entities.filter(
    (e) => e.owner !== player && isCamouflaged(state, e),
  );
  const hiddenIds = new Set(camouflaged.map((e) => e.id));
  const atCamouflaged = (point: Point) =>
    camouflaged.some((e) => e.x === point.x && e.y === point.y);
  const concealed = (e: GameState["events"][number]) =>
    hiddenIds.has(e.entityId) ||
    (e.healedId !== undefined
      ? hiddenIds.has(e.healedId)
      : e.type === "heal" && (atCamouflaged(e.from) || atCamouflaged(e.to)));
  const seen = (point: Point) => pointExplored(view, player, point);
  const car = state.cableCar;
  const journey = car?.journey;
  const { bridges, terrain } = observedBridges(view, player);
  const entities = state.entities
    .filter((e) => canObserve(view, player, e))
    .map((e) => {
      let visible = e;
      // Own units remember who shot them; keep that id only while the
      // attacker itself is observable, so it reveals nothing hidden.
      if (e.lastAttackerId !== null) {
        const attacker = state.entities.find((a) => a.id === e.lastAttackerId);
        if (!attacker || !canObserve(view, player, attacker))
          visible = { ...visible, lastAttackerId: null, lastAttackedTick: -1 };
      }
      // A formation's private plan can identify members still in the shroud.
      if (e.owner !== player && e.passageMove) {
        visible = { ...visible };
        delete visible.passageMove;
      }
      if (e.owner !== player && e.scoutNavigation) {
        visible = { ...visible };
        delete visible.scoutNavigation;
      }
      // Where the enemy gathers each category (#544) is its own plan.
      if (e.owner !== player && e.rallyOverrides) {
        visible = { ...visible };
        delete visible.rallyOverrides;
      }
      // Who rides in an enemy Troop Transport (#392) is hidden.
      if (e.owner !== player && e.passengers) {
        visible = { ...visible };
        delete visible.passengers;
      }
      if (e.owner !== player) visible = observedUnitUpgrade(state, visible);
      if (e.owner !== player && visible.ambush) {
        visible = { ...visible };
        delete visible.ambush;
      }
      return visible;
    });
  return {
    ...state,
    map: {
      ...state.map,
      terrain,
      deposits: state.map.deposits.filter(seen),
    },
    bridges,
    ...(car && journey
      ? {
          cableCar: {
            ...car,
            journey: {
              ...journey,
              passengers: journey.passengers.filter(
                (unit) => unit.owner === player,
              ),
            },
          },
        }
      : {}),
    entities,
    garrisons: (state.garrisons ?? [])
      .filter((building) => building.owner === player || seen(building))
      .map((building) =>
        building.owner === player
          ? building
          : { ...building, occupants: [], exitBlocked: false },
      ),
    tunnels: state.tunnels.filter((t) => knownTunnel(view, player, t)),
    mines: state.mines.filter(
      (m) => m.owner === player || inBuildArea(state, player, m.tileX, m.tileY),
    ),
    trenches: state.trenches.filter(
      (t) => t.owner === player || isExplored(view, player, t.tileX, t.tileY),
    ),
    commands: state.commands.filter((c) => c.playerId === player),
    events: state.events.flatMap((e) => {
      if (e.owner === player) return [e];
      if (e.type === "ambush-triggered") return [];
      if (concealed(e)) return [];
      if (e.type === "bridge-destroyed") {
        const span = state.bridges.find((b) => b.id === e.bridgeId);
        return span && seesBridge(view, player, span) ? [e] : [];
      }
      // Which unit the other side healed is kept only while the player can
      // observe that unit, as for a remembered attacker, so no hidden unit's
      // id is given away.
      if (e.healedId !== undefined) {
        const healed = state.entities.find((u) => u.id === e.healedId);
        if (!healed || !canObserve(state, player, healed)) {
          e = { ...e };
          delete e.healedId;
        }
      }
      if (e.tunnelId !== undefined) {
        const source = state.entities.find((unit) => unit.id === e.entityId);
        return source?.tunnel?.id === e.tunnelId &&
          canObserve(view, player, source)
          ? [e]
          : [];
      }
      const from = seen(e.from),
        to = seen(e.to);
      if (from && to) return [e];
      // A shot's hit details name both ends, so they go with either one.
      const bare = { ...e };
      delete bare.hit;
      if (from) return [{ ...bare, to: e.from }];
      if (to) return [{ ...bare, from: e.to, entityId: HIDDEN_SOURCE }];
      return [];
    }),
    // A Base Blast is seen with its headquarters.
    baseBlasts: state.baseBlasts.filter(
      (b) =>
        b.owner === player || entities.some((e) => e.id === b.headquartersId),
    ),
    airstrikes: state.airstrikes.flatMap((strike) => {
      if (strike.owner === player) return [strike];
      if (!strike.targets)
        return isExplored(view, player, strike.tileX, strike.tileY)
          ? [strike]
          : [];
      const targets = strike.targets.filter(({ tileX, tileY }) =>
        isExplored(view, player, tileX, tileY),
      );
      return targets.length
        ? [{ ...strike, targets, tileX: targets[0]!.tileX }]
        : [];
    }),
    wrecks: state.wrecks.filter((w) => w.owner === player || seen(w)),
    // Strike drones (#159): your own always; an enemy drone while it flies
    // over explored ground or is aimed at an explored tile, so the warning
    // marker reaches a defender who has seen that ground. Its launching
    // headquarters stays anonymous unless that headquarters is observed.
    drones: state.drones.flatMap((d) => {
      if (d.owner === player) return [d];
      if (!seen(d) && !isExplored(view, player, d.tileX, d.tileY)) return [];
      const base = state.entities.find((e) => e.id === d.headquartersId);
      return [
        base && canObserve(view, player, base)
          ? d
          : { ...d, headquartersId: HIDDEN_SOURCE },
      ];
    }),
    // Recon drones (#370): your own always; an enemy one while it is over
    // ground you have explored or in sight of your own recon drone.
    recons: state.recons.flatMap((r) => {
      if (r.owner === player) return [r];
      if (!seen(r) && !reconSees(state, player, r)) return [];
      const base = state.entities.find((e) => e.id === r.headquartersId);
      return [
        base && canObserve(view, player, base)
          ? r
          : { ...r, headquartersId: HIDDEN_SOURCE },
      ];
    }),
    supplyDrop: observedSupplyDrop(view, player),
    players,
    explored,
    ...observedTerritory(state, player),
    // Survival (#230): the wave schedule and credited budgets are public, but
    // which red units exist is hidden information. Only red, which owns the
    // wave units, sees their ids; the player sees enemies through `entities`.
    ...(state.survival && {
      survival: {
        credited: state.survival.credited,
        units: player === 1 ? state.survival.units : [],
      },
    }),
  };
}

/**
 * Bridges and terrain as `player` knows them (#594): a span they do not see
 * is intact at full health, so a collapse there leaves bridge tiles. Returns
 * the state's own arrays when nothing is hidden; never mutates `state`.
 */
function observedBridges(
  state: Readonly<GameState>,
  player: PlayerId,
): { bridges: BridgeSpan[]; terrain: number[] } {
  let terrain = state.map.terrain;
  let changed = false;
  const bridges = state.bridges.map((span) => {
    if (span.health === BRIDGE_HEALTH || seesBridge(state, player, span))
      return span;
    changed = true;
    if (span.health === 0) {
      if (terrain === state.map.terrain) terrain = [...terrain];
      for (const tile of span.tiles) terrain[tile] = TERRAIN_BRIDGE;
    }
    return { ...span, health: BRIDGE_HEALTH };
  });
  return { bridges: changed ? bridges : state.bridges, terrain };
}

/** The crate as `player` knows it; see `observe`. Never mutates `state`. */
function observedSupplyDrop(
  state: Readonly<GameState>,
  player: PlayerId,
): GameState["supplyDrop"] {
  const drop = state.supplyDrop;
  if (!drop || isExplored(state, player, drop.tileX, drop.tileY)) return drop;
  return { ...drop, holder: null, progress: 0 };
}

/**
 * Territory (#365) follows the same rule as entities: the real owner and
 * capture progress on ground the observer has explored, a neutral tile with
 * no progress elsewhere. Enemy units on explored ground are always visible,
 * so the border shows nothing they do not already show.
 */
function observedTerritory(
  state: Readonly<GameState>,
  player: PlayerId,
): Pick<GameState, "territory"> {
  const territory = state.territory;
  if (!territory) return {};
  const explored = state.explored[player];
  return {
    territory: {
      owner: territory.owner.map((o, i) => (explored[i] === 1 ? o : -1)),
      progress: territory.progress.map((p, i) => (explored[i] === 1 ? p : 0)),
    },
  };
}
