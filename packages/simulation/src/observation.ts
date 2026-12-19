import type { Entity, GameState, PlayerId, Point } from "@bac/shared";
import { tileOf } from "./buildings/occupancy";
import { DEFINITIONS } from "@bac/content";
import { battleDistance } from "./layers";
import { isExplored, isVisible } from "./systems/vision";
import { footprintVisible, pointVisible } from "./systems/sight-memory";
import { scanActive } from "./scan";
import { inBuildArea } from "./buildings/placement";
import { isCamouflaged } from "./systems/camouflage";
import { reconSees } from "./systems/recon";
import { observedUnitUpgrade } from "./commands/unit-upgrade";
import { garrisonOccupants } from "./garrisons/state";

export { pointVisible };

/** The `entityId` of an observed event whose source is out of sight. */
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

/** Every tile marked, kept per map so finished-match frames allocate nothing. */
const allExplored = new WeakMap<GameState["map"], number[]>();

function allExploredTiles(state: Readonly<GameState>): number[] {
  let tiles = allExplored.get(state.map);
  if (!tiles) {
    tiles = state.map.terrain.map(() => 1);
    allExplored.set(state.map, tiles);
  }
  return tiles;
}

/**
 * The whole battlefield, unhidden: explored and in sight everywhere, so
 * nothing needs remembering (#358). For a match that has ended, and for the
 * player's own view during a map scan.
 */
function revealed(state: Readonly<GameState>): GameState {
  const tiles = allExploredTiles(state);
  return {
    ...state,
    nextId: 0,
    nextProductionId: 0,
    explored: [tiles, tiles],
    visible: [tiles, tiles],
    rememberedBuildings: [[], []],
  };
}

/**
 * A scan changes only what this player's observation treats as explored and
 * in sight.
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
 * Whether `player` can see `entity` now: always for their own, otherwise
 * when it stands on a tile in the player's current sight (a building on any
 * tile of its footprint), or while one of the player's recon drones (#370)
 * has it in sight. With live sight (#358) ground explored earlier does not
 * count; without it, every explored tile is in sight (`sightOf`). A recon
 * drone's sight is live in both modes: it explores nothing.
 * Tunnels have their own rules: a unit underground is seen only by the
 * player's own units underground within their vision, and both entrances of
 * a tunnel the player has discovered stay known.
 */
export function canObserve(
  state: Readonly<GameState>,
  player: PlayerId,
  entity: Entity,
): boolean {
  if (entity.owner === player) return true;
  if (garrisonOccupants(state).some((unit) => unit.id === entity.id))
    return false;
  // A camouflaged enemy is hidden even on explored ground, and with live
  // sight even in sight (#321, #358).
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
  return footprintVisible(state, player, entity);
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
 * Allow-listed public view of a visible enemy entity. Every field not
 * explicitly projected here (orders, waypoints, paths, production queues,
 * repeat mode, rally points, guard/retaliation posts, crowd stall, passage
 * plans, scout navigation, passengers, repair bays, ambush, and any future
 * private planner state) stays hidden by default.
 */
function observedEnemyEntity(
  state: Readonly<GameState>,
  view: Readonly<GameState>,
  player: PlayerId,
  entity: Entity,
): Entity {
  let lastAttackerId = entity.lastAttackerId;
  let lastAttackedTick = entity.lastAttackedTick;
  if (lastAttackerId !== null) {
    const attacker = state.entities.find((a) => a.id === lastAttackerId);
    if (!attacker || !canObserve(view, player, attacker)) {
      lastAttackerId = null;
      lastAttackedTick = -1;
    }
  }
  const projected: Entity = {
    id: entity.id,
    owner: entity.owner,
    kind: entity.kind,
    x: entity.x,
    y: entity.y,
    health: entity.health,
    maxHealth: entity.maxHealth,
    shield: entity.shield,
    maxShield: entity.maxShield,
    order: { type: "idle" },
    facing: entity.facing,
    cargo: entity.cargo,
    harvestProgress: entity.harvestProgress,
    queue: [],
    rally: { x: entity.x, y: entity.y },
    construction: entity.construction,
    repair: entity.repair,
    nextRepairTick: entity.nextRepairTick,
    nextHealTick: entity.nextHealTick,
    camouflagedUntil: entity.camouflagedUntil,
    camouflageProgress: entity.camouflageProgress,
    lastAttackerId,
    lastAttackedTick,
    clearProgress: entity.clearProgress,
    ...(entity.sniperTargetPriority !== undefined && {
      sniperTargetPriority: entity.sniperTargetPriority,
    }),
    ...(entity.fortificationApplied && { fortificationApplied: true as const }),
    ...(entity.tunnel !== undefined && { tunnel: entity.tunnel }),
    ...(entity.ironCurtain && { ironCurtain: true as const }),
    ...(entity.movement !== undefined && {
      movement: { path: [], pathGoal: "", blockedTicks: 0 },
    }),
    ...(entity.weapon !== undefined && { weapon: entity.weapon }),
    ...(entity.movedAt !== undefined && { movedAt: entity.movedAt }),
    ...(entity.hullFacing !== undefined && { hullFacing: entity.hullFacing }),
    ...(entity.cargoValue !== undefined && { cargoValue: entity.cargoValue }),
    ...(entity.charge !== undefined && { charge: entity.charge }),
    ...(entity.uav !== undefined && { uav: entity.uav }),
    ...(entity.pinnedUntil !== undefined && {
      pinnedUntil: entity.pinnedUntil,
    }),
    ...(entity.frozenUntil !== undefined && {
      frozenUntil: entity.frozenUntil,
    }),
    ...(entity.freezeImmuneUntil !== undefined && {
      freezeImmuneUntil: entity.freezeImmuneUntil,
    }),
    ...(entity.burn !== undefined && { burn: entity.burn }),
    ...(entity.pinImmuneUntil !== undefined && {
      pinImmuneUntil: entity.pinImmuneUntil,
    }),
    ...(entity.extractsDepositId !== undefined && {
      extractsDepositId: entity.extractsDepositId,
    }),
    ...(entity.stimUntil !== undefined && { stimUntil: entity.stimUntil }),
    ...(entity.upgradeReadyTick !== undefined && {
      upgradeReadyTick: entity.upgradeReadyTick,
    }),
  };
  return observedUnitUpgrade(state, projected);
}

/**
 * Everything `player` is allowed to know, as a game state: the opponent and
 * the screen both read this, so neither sees more than the other could.
 *
 * - Enemy entities appear only within the player's current sight (#358).
 *   Enemy buildings seen before and not since are in
 *   `rememberedBuildings`, without health or anything else current.
 *   Without live sight, sight is every explored tile (`sightOf`).
 * - With live sight, every crystal field is shown, the map being public,
 *   but outside current sight with the amount the player last saw
 *   (`rememberedDeposits`). A salvage pile (#136) is not part of the map: it
 *   appears where a Harvester was destroyed, so outside current sight it is
 *   shown only once the player has seen it. Without live sight, only
 *   deposits on explored ground are shown.
 * - Mines are hidden from the other player, even on explored tiles, except
 *   inside that player's own build area. No new mine may be laid there, so
 *   this only shows mines from older snapshots, which building placement
 *   would otherwise detect.
 * - Another player's Base Blast is kept only while its headquarters is seen.
 * - Only the player's own pending commands, credits, research, exploration,
 *   sight and memory are kept.
 * - The supply crate is a public objective: its tile, landing tick and so its
 *   phase and countdown are always kept. Who holds it, and for how long, is
 *   kept only while the player sees the crate's tile; otherwise a copy
 *   reports `holder: null, progress: 0`.
 * - Another player's battle events appear when they start or end on a tile
 *   in sight. An end out of sight is moved onto the visible end, and a
 *   hidden origin also loses its shooter id (0, never an entity id), so a
 *   shot from out of sight is seen and heard landing without revealing
 *   where it came from or what fired it. Either way the shot loses its hit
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
  /** The player's own value in its slot, `none` in the other's. */
  const own = <T>(value: T, none: T): [T, T] =>
    player === 0 ? [value, none] : [none, value];
  const seen = (point: Point) => pointVisible(view, player, point);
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
  const car = state.cableCar;
  const journey = car?.journey;
  const entities = state.entities
    .filter((e) => canObserve(view, player, e))
    .map((e) => {
      if (e.owner !== player)
        return observedEnemyEntity(state, view, player, e);
      // Own units remember who shot them; keep that id only while the
      // attacker itself is observable, so it reveals nothing hidden.
      if (e.lastAttackerId !== null) {
        const attacker = state.entities.find((a) => a.id === e.lastAttackerId);
        if (!attacker || !canObserve(view, player, attacker))
          return { ...e, lastAttackerId: null, lastAttackedTick: -1 };
      }
      return e;
    });
  const memory = state.rememberedDeposits[player];
  return {
    ...state,
    // Match-wide ID counters advance for hidden creations by either side, so
    // sanitize them on the observed view while leaving authoritative state intact (#849).
    nextId: 0,
    nextProductionId: 0,
    map: {
      ...state.map,
      deposits: state.liveSight
        ? state.map.deposits.flatMap((d) => {
            if (seen(d)) return [d];
            const last = memory.find((m) => m.id === d.id);
            // A field is remembered from the start; a pile never seen is
            // left out, or it would show where a Harvester was destroyed.
            return last ? [{ ...d, amount: last.amount }] : [];
          })
        : state.map.deposits.filter(seen),
    },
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
    ...(state.pontoons
      ? {
          pontoons: state.pontoons.filter(
            (p) =>
              p.owner === player ||
              p.tiles.some((t) => isExplored(view, player, t.tileX, t.tileY)),
          ),
        }
      : {}),
    commands: state.commands.filter((c) => c.playerId === player),
    events: state.events.flatMap((e) => {
      if (e.owner === player) return [e];
      if (e.type === "ambush-triggered" || e.type === "pontoon-blocked")
        return [];
      if (concealed(e)) return [];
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
        return isVisible(view, player, strike.tileX, strike.tileY)
          ? [strike]
          : [];
      const targets = strike.targets.filter(({ tileX, tileY }) =>
        isVisible(view, player, tileX, tileY),
      );
      return targets.length
        ? [{ ...strike, targets, tileX: targets[0]!.tileX }]
        : [];
    }),
    ...(state.freezeShots && {
      freezeShots: state.freezeShots.filter((shot) => {
        const target = entities.find((unit) => unit.id === shot.targetId);
        return target && (shot.owner === player || seen(shot.from));
      }),
    }),
    wrecks: state.wrecks.filter((w) => w.owner === player || seen(w)),
    // Strike drones (#159): your own always; an enemy drone while it flies
    // over ground in sight or is aimed at a tile in sight (#358), so the
    // warning marker reaches a defender watching that ground, like an
    // airstrike's. Its launching headquarters stays anonymous unless that
    // headquarters is observed.
    drones: state.drones.flatMap((d) => {
      if (d.owner === player) return [d];
      if (!seen(d) && !isVisible(view, player, d.tileX, d.tileY)) return [];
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
    explored: own(view.explored[player], []),
    visible: own(view.visible[player], []),
    // Only buildings not seen now: a building in sight is in `entities`.
    rememberedBuildings: own(
      view.rememberedBuildings[player].filter(
        (b) => !entities.some((e) => e.id === b.id),
      ),
      [],
    ),
    rememberedDeposits: own(state.rememberedDeposits[player], []),
    ...(state.rememberedTerritory
      ? {
          rememberedTerritory: own(state.rememberedTerritory[player], []),
        }
      : {}),
    ...observedTerritory(view, player),
    ...(state.rememberedObjectives
      ? {
          rememberedObjectives: own(
            { ...state.rememberedObjectives[player] },
            {},
          ),
        }
      : {}),
    ...observedObjectives(view, player),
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

/** The crate as `player` knows it; see `observe`. Never mutates `state`. */
function observedSupplyDrop(
  state: Readonly<GameState>,
  player: PlayerId,
): GameState["supplyDrop"] {
  const drop = state.supplyDrop;
  if (!drop || isVisible(state, player, drop.tileX, drop.tileY)) return drop;
  return { ...drop, holder: null, progress: 0 };
}

/**
 * Territory (#365) follows the same rule as entities: the real owner and
 * capture progress on ground the observer has explored, a neutral tile with
 * no progress elsewhere. Enemy units on explored ground are always visible,
 * so the border shows nothing they do not already show. With live sight
 * (#358) they are not, so out of current sight the border is the one the
 * player last saw (`rememberedTerritory`), with no progress.
 */
function observedTerritory(
  state: Readonly<GameState>,
  player: PlayerId,
): Pick<GameState, "territory"> {
  const territory = state.territory;
  if (!territory) return {};
  const explored = state.explored[player];
  const memory = state.rememberedTerritory?.[player];
  if (state.liveSight && memory) {
    // Live sight (#358): enemies on explored ground out of sight are hidden,
    // so the border there is the one last seen, with no capture under way.
    const visible = state.visible[player];
    return {
      territory: {
        owner: territory.owner.map((o, i) =>
          explored[i] !== 1 ? -1 : visible[i] === 1 ? o : (memory[i] ?? -1),
        ),
        progress: territory.progress.map((p, i) => (visible[i] === 1 ? p : 0)),
      },
    };
  }
  return {
    territory: {
      owner: territory.owner.map((o, i) => (explored[i] === 1 ? o : -1)),
      progress: territory.progress.map((p, i) => (explored[i] === 1 ? p : 0)),
    },
  };
}

/**
 * Strategic Objectives under Fog of War and Map Scan (`view` includes active
 * scans). A player always sees full live state for visible objectives, and
 * keeps ownership + contested alerts for objectives they currently control
 * without leaking unseen enemy progress on neutral/enemy points under Live Sight.
 */
function observedObjectives(
  state: Readonly<GameState>,
  player: PlayerId,
): Pick<GameState, "objectives"> {
  const objectives = state.objectives;
  const specs = state.map.objectives;
  if (!objectives || !specs || objectives.length === 0) return {};
  const { width } = state.map;
  const explored = state.explored[player];
  const visible = state.visible[player];
  const memory = state.rememberedObjectives?.[player];

  return {
    objectives: objectives.map((obj, i) => {
      const spec = specs[i];
      if (!spec) return { ...obj };
      const idx = spec.tileY * width + spec.tileX;
      const inSight = state.liveSight
        ? visible[idx] === 1
        : explored[idx] === 1;
      if (inSight) return { ...obj };
      if (obj.owner === player) {
        return {
          ...obj,
          progress: state.liveSight ? obj.progress : obj.progress,
          contested: obj.contested,
        };
      }
      if (state.liveSight && memory) {
        const lastOwner = memory[spec.id] ?? null;
        return {
          id: obj.id,
          owner: lastOwner,
          progress: lastOwner !== null ? 2000 : 0,
          progressPlayer: lastOwner,
          contested: false,
          graceTicks: 0,
        };
      }
      return {
        id: obj.id,
        owner: null,
        progress: 0,
        progressPlayer: null,
        contested: false,
        graceTicks: 0,
      };
    }),
  };
}
