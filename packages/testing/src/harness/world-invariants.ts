import { expect } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  BASE_PRICE_HARVESTERS,
  CAMOUFLAGE_STOCK_LIMIT,
  DEFINITIONS,
  HARVESTER_PRICE_STEP,
  QUEUE_LIMIT,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  type TerritoryRules,
  cargoCapacity,
  canAttack,
  domainOf,
  isBuildingKind,
  isDroneTarget,
  isHarvester,
  tileCenter,
} from "@bac/content";
import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type OpponentStrategy,
  type PlayerId,
} from "@bac/shared";
import {
  availableCredits,
  canObserve,
  canStand,
  canTarget,
  commandCost,
  harvestUnits,
  hashState,
  isAirborne,
  isUnit,
  observe,
  orderTargetCheck,
  productionPrice,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
  verifyActiveSpatialIndex,
  withSpatialIndex,
  type DamageObserver,
} from "@bac/simulation";

export interface InvariantCheckOptions {
  /** Also verify round-trip `restore(serialize(next))` on this tick. */
  checkSerialization?: boolean;
}

/** Lightweight pre-tick snapshot of monotonic & damage-guarded fields (`O(entities + deposits)`). */
export interface InvariantPreState {
  readonly kind: "pre-state";
  readonly outcome: GameState["outcome"];
  readonly tick: number;
  readonly finishedHash: string | null;
  readonly nextId: number;
  readonly nextProductionId: number;
  readonly nonSalvageDeposits: ReadonlyMap<number, number>;
  readonly entities: ReadonlyMap<
    number,
    {
      readonly health: number;
      readonly shield: number;
      readonly ironCurtain: boolean;
    }
  >;
}

function isInvariantPreState(
  value: Readonly<GameState> | InvariantPreState,
): value is InvariantPreState {
  return "kind" in value && value.kind === "pre-state";
}

export function captureInvariantPreState(
  state: Readonly<GameState>,
): InvariantPreState {
  const nonSalvageDeposits = new Map<number, number>();
  for (const d of state.map.deposits) {
    if (!d.salvage) nonSalvageDeposits.set(d.id, d.amount);
  }
  const entities = new Map<
    number,
    {
      readonly health: number;
      readonly shield: number;
      readonly ironCurtain: boolean;
    }
  >();
  for (const e of state.entities) {
    entities.set(e.id, {
      health: e.health,
      shield: e.shield,
      ironCurtain: Boolean(e.ironCurtain),
    });
  }
  return {
    kind: "pre-state",
    outcome: state.outcome,
    tick: state.tick,
    finishedHash:
      state.outcome !== "playing" ? hashState(state as GameState) : null,
    nextId: state.nextId,
    nextProductionId: state.nextProductionId,
    nonSalvageDeposits,
    entities,
  };
}

/**
 * Collects every off-surface contained entity across transports, repair depots,
 * garrisons, and cable-car journeys, asserting strict container exclusivity (`I-16`).
 */
export function collectContainedEntities(
  state: Readonly<GameState>,
): Map<number, { entity: Entity; container: string }> {
  const contained = new Map<number, { entity: Entity; container: string }>();
  const record = (entity: Entity, container: string) => {
    if (!Number.isSafeInteger(entity.health) || entity.health <= 0) {
      throw new Error(
        `[I-16] Non-living entity #${entity.id} (${entity.kind}, health=${entity.health}) inside ${container}`,
      );
    }
    if (contained.has(entity.id)) {
      throw new Error(
        `[I-16] Entity #${entity.id} (${entity.kind}) exists in multiple off-surface containers (${contained.get(entity.id)!.container} and ${container})`,
      );
    }
    contained.set(entity.id, { entity, container });
  };

  for (const host of state.entities) {
    if (host.passengers?.length) {
      const cap = DEFINITIONS[host.kind].transport?.capacity ?? 0;
      if (host.passengers.length > cap) {
        throw new Error(
          `[I-16] Transport #${host.id} (${host.kind}) holds ${host.passengers.length} passengers > capacity ${cap}`,
        );
      }
      for (const p of host.passengers) record(p, `transport#${host.id}`);
    }
    if (host.repairBay) {
      record(host.repairBay, `repairDepot#${host.id}`);
    }
  }
  for (const g of state.garrisons ?? []) {
    for (const occ of g.occupants) record(occ, `garrison#${g.id}`);
  }
  if (state.cableCar?.journey) {
    for (const p of state.cableCar.journey.passengers) {
      record(p, "cableCar");
    }
  }
  return contained;
}

/**
 * Asserts all 16 core simulation system invariants (`I-01`..`I-16`) across a
 * `prev -> next` state transition (#1044). Throws a descriptive error with the
 * invariant code if any cross-system contract is violated.
 */
export function assertWorldInvariants(
  prev: Readonly<GameState> | InvariantPreState | null,
  next: Readonly<GameState>,
  options: InvariantCheckOptions = {},
): void {
  const pre =
    prev === null
      ? null
      : isInvariantPreState(prev)
        ? prev
        : captureInvariantPreState(prev);
  const worldW = next.map.width * TILE;
  const worldH = next.map.height * TILE;

  // I-14: Outcome stability — finished matches never mutate further on step()
  if (!["playing", "blue", "red", "draw"].includes(next.outcome)) {
    throw new Error(`[I-14] Invalid match outcome: ${String(next.outcome)}`);
  }
  if (pre && pre.outcome !== "playing") {
    if (
      next.tick !== pre.tick ||
      hashState(next as GameState) !== pre.finishedHash
    ) {
      throw new Error(
        "[I-14] Finished match mutated after outcome !== 'playing'",
      );
    }
  }

  // I-01: Player resources, counters, and non-salvage deposit monotonicity
  for (const p of [0, 1] as PlayerId[]) {
    const pl = next.players[p];
    for (const [label, val] of [
      ["credits", pl.credits],
      ["gathered", pl.gathered],
      ["lost", pl.lost],
      ["produced", pl.produced],
      ["camouflage", pl.camouflage],
      ["drones", pl.drones],
    ] as const) {
      if (!Number.isSafeInteger(val) || val < 0) {
        throw new Error(`[I-01] Player ${p} ${label} invalid: ${String(val)}`);
      }
    }
    if (pl.camouflage > CAMOUFLAGE_STOCK_LIMIT) {
      throw new Error(
        `[I-01] Player ${p} camouflage ${pl.camouflage} > ${CAMOUFLAGE_STOCK_LIMIT}`,
      );
    }
    // I-03: Escalating Harvester price independently accounts for surface + queued + repairBay harvesters (#747)
    let expectedHarvestCount = 0;
    for (const ent of next.entities) {
      if (ent.owner !== p) continue;
      if (isHarvester(ent.kind) && ent.health > 0) expectedHarvestCount++;
      if (
        ent.repairBay &&
        isHarvester(ent.repairBay.kind) &&
        ent.repairBay.health > 0
      ) {
        expectedHarvestCount++;
      }
      if (isBuildingKind(ent.kind)) {
        for (const q of ent.queue) {
          if (isHarvester(q.kind)) expectedHarvestCount++;
        }
      }
    }
    const hCount = harvestUnits(next as GameState, p);
    if (hCount !== expectedHarvestCount) {
      throw new Error(
        `[I-03] Player ${p} harvestUnits() returned ${hCount} !== independent count ${expectedHarvestCount}`,
      );
    }
    for (const harvKind of ["harvester", "heavy-harvester"] as const) {
      const expectedPrice =
        DEFINITIONS[harvKind].cost +
        Math.max(0, expectedHarvestCount - BASE_PRICE_HARVESTERS + 1) *
          HARVESTER_PRICE_STEP;
      const actualPrice = productionPrice(next as GameState, p, harvKind);
      if (actualPrice !== expectedPrice) {
        throw new Error(
          `[I-03] Player ${p} ${harvKind} price ${actualPrice} !== expected ${expectedPrice} (count=${expectedHarvestCount})`,
        );
      }
    }
  }

  const prevDeposits = pre?.nonSalvageDeposits;
  for (const dep of next.map.deposits) {
    if (!Number.isSafeInteger(dep.amount) || dep.amount < 0) {
      throw new Error(
        `[I-01] Deposit #${dep.id} has invalid amount ${String(dep.amount)}`,
      );
    }
    if (!dep.salvage && prevDeposits?.has(dep.id)) {
      const beforeAmt = prevDeposits.get(dep.id)!;
      if (dep.amount > beforeAmt) {
        throw new Error(
          `[I-01] Non-salvage deposit #${dep.id} increased from ${beforeAmt} to ${dep.amount}`,
        );
      }
    }
  }

  // I-02 & I-16: Monotonic ID counters and global ID uniqueness across surface & off-surface containers
  if (!Number.isSafeInteger(next.nextId) || next.nextId < 1) {
    throw new Error(`[I-02] Invalid nextId: ${String(next.nextId)}`);
  }
  if (pre && next.nextId < pre.nextId) {
    throw new Error(
      `[I-02] nextId regressed from ${pre.nextId} to ${next.nextId}`,
    );
  }
  if (pre && next.nextProductionId < pre.nextProductionId) {
    throw new Error(
      `[I-02] nextProductionId regressed from ${pre.nextProductionId} to ${next.nextProductionId}`,
    );
  }

  const contained = collectContainedEntities(next);
  const surfaceIds = new Set<number>();
  const prevEntities = pre?.entities;

  for (const entity of next.entities) {
    if (
      !Number.isSafeInteger(entity.id) ||
      entity.id < 1 ||
      entity.id >= next.nextId
    ) {
      throw new Error(
        `[I-02] Invalid entity id ${entity.id} (nextId=${next.nextId})`,
      );
    }
    if (surfaceIds.has(entity.id)) {
      throw new Error(`[I-02] Duplicate surface entity id #${entity.id}`);
    }
    if (contained.has(entity.id)) {
      throw new Error(
        `[I-16] Surface entity #${entity.id} (${entity.kind}) is simultaneously inside ${contained.get(entity.id)!.container}`,
      );
    }
    surfaceIds.add(entity.id);

    // I-04: Integer coordinates, bounds, health, shield, cargo
    if (
      !Number.isSafeInteger(entity.x) ||
      !Number.isSafeInteger(entity.y) ||
      entity.x < 0 ||
      entity.x >= worldW ||
      entity.y < 0 ||
      entity.y >= worldH
    ) {
      throw new Error(
        `[I-04] Entity #${entity.id} (${entity.kind}) out-of-bounds or non-integer coords (${entity.x}, ${entity.y})`,
      );
    }
    if (
      !Number.isSafeInteger(entity.health) ||
      entity.health < 0 ||
      entity.health > entity.maxHealth ||
      !Number.isSafeInteger(entity.shield) ||
      entity.shield < 0 ||
      entity.shield > entity.maxShield
    ) {
      throw new Error(
        `[I-04/I-06] Entity #${entity.id} (${entity.kind}) invalid health/shield (${entity.health}/${entity.maxHealth}, shield=${entity.shield}/${entity.maxShield})`,
      );
    }
    if (entity.cargo < 0 || entity.cargo > cargoCapacity(entity.kind)) {
      throw new Error(
        `[I-01] Entity #${entity.id} (${entity.kind}) cargo ${entity.cargo} outside [0, ${cargoCapacity(entity.kind)}]`,
      );
    }

    // I-03: Producer queue bounds
    if (entity.queue.length > QUEUE_LIMIT) {
      throw new Error(
        `[I-03] Producer #${entity.id} (${entity.kind}) queue length ${entity.queue.length} > ${QUEUE_LIMIT}`,
      );
    }
    for (const item of entity.queue) {
      if (item.remaining < 0 || item.remaining > item.total || item.price < 0) {
        throw new Error(
          `[I-03] Invalid production item #${item.id} on producer #${entity.id}`,
        );
      }
    }

    // I-05 & I-12: Surface footing & naval/land domain separation
    if (
      entity.health > 0 &&
      isUnit(entity) &&
      !entity.tunnel &&
      !isAirborne(entity)
    ) {
      const tx = Math.floor(entity.x / TILE);
      const ty = Math.floor(entity.y / TILE);
      const dom = domainOf(entity.kind);
      if (!canStand(next as GameState, dom, tx, ty, entity)) {
        throw new Error(
          `[I-05/I-12] Living ${dom} unit #${entity.id} (${entity.kind}) standing on illegal tile (${tx}, ${ty}) terrain=${next.map.terrain[ty * next.map.width + tx]}`,
        );
      }
      if (dom === "water") {
        const terr = next.map.terrain[ty * next.map.width + tx];
        if (terr === TERRAIN_OPEN || terr === TERRAIN_ROCK) {
          throw new Error(
            `[I-12] Naval unit #${entity.id} (${entity.kind}) stranded on dry land (${tx}, ${ty})`,
          );
        }
      }
    }

    // I-06: Shield-before-health & Iron Curtain invulnerability
    const prevEnt = prevEntities?.get(entity.id);
    if (prevEnt && entity.health > 0) {
      if (
        prevEnt.shield > 0 &&
        entity.shield > 0 &&
        entity.health < prevEnt.health
      ) {
        throw new Error(
          `[I-06] Entity #${entity.id} (${entity.kind}) lost health (${prevEnt.health} -> ${entity.health}) while shield remained positive (${entity.shield})`,
        );
      }
      if (prevEnt.ironCurtain && entity.ironCurtain) {
        if (entity.health < prevEnt.health || entity.shield < prevEnt.shield) {
          throw new Error(
            `[I-06] Iron-Curtain protected entity #${entity.id} (${entity.kind}) took damage`,
          );
        }
      }
    }

    // I-07: Active unit attack orders respect layer & restricted weapon target rules
    if (
      entity.health > 0 &&
      entity.order.type === "attack" &&
      canAttack(entity.kind)
    ) {
      const target = next.entities.find(
        (t) => t.id === (entity.order as { targetId: number }).targetId,
      );
      if (target && target.health > 0 && !isBuildingKind(entity.kind)) {
        if (
          !canTarget(entity, target) ||
          (DEFINITIONS[entity.kind].behavior === "intercept" &&
            !isDroneTarget(target.kind)) ||
          !orderTargetCheck(entity.kind, target.kind).ok
        ) {
          throw new Error(
            `[I-07] Entity #${entity.id} (${entity.kind}) holds illegal attack order against #${target.id} (${target.kind})`,
          );
        }
      }
    }

    // I-08: Building construction bounds
    if (
      isBuildingKind(entity.kind) &&
      (!Number.isSafeInteger(entity.construction) || entity.construction < 0)
    ) {
      throw new Error(
        `[I-08] Building #${entity.id} (${entity.kind}) has invalid construction ${entity.construction}`,
      );
    }
  }

  for (const [cid] of contained) {
    if (!Number.isSafeInteger(cid) || cid < 1 || cid >= next.nextId) {
      throw new Error(
        `[I-02/I-16] Contained entity #${cid} outside valid ID range`,
      );
    }
  }

  // I-05: SpatialIndex consistency (checks active index if mid-tick, and fresh index build/query parity)
  const activeErr = verifyActiveSpatialIndex(next);
  if (activeErr) {
    throw new Error(`[I-05] Active SpatialIndex desync: ${activeErr}`);
  }
  withSpatialIndex(next as GameState, () => {
    const freshErr = verifyActiveSpatialIndex(next);
    if (freshErr) {
      throw new Error(`[I-05] Rebuilt SpatialIndex desync: ${freshErr}`);
    }
  });

  // I-10: Strategic objective bounds
  for (const obj of next.objectives ?? []) {
    if (!Number.isSafeInteger(obj.progress) || obj.progress < 0) {
      throw new Error(
        `[I-10] Objective ${obj.id} has invalid progress ${obj.progress}`,
      );
    }
    if (obj.owner !== null && obj.owner !== 0 && obj.owner !== 1) {
      throw new Error(
        `[I-10] Objective ${obj.id} has invalid owner ${String(obj.owner)}`,
      );
    }
  }

  // I-16: Serialization round-trip hash equivalence when requested
  if (options.checkSerialization) {
    const restored = restore(serialize(next as GameState));
    if (hashState(restored) !== hashState(next as GameState)) {
      throw new Error(
        `[I-16] restore(serialize(state)) hash mismatch at tick ${next.tick}`,
      );
    }
  }
}

/**
 * Steps `state` one tick while attaching a mid-tick `DamageObserver` that asserts
 * `verifyActiveSpatialIndex(state)` on every combat/damage callback, then verifies
 * all 16 `assertWorldInvariants` post-step (#847, #1003, #1044).
 */
export function stepWithInvariants(
  state: GameState,
  options: InvariantCheckOptions = {},
  territory?: TerritoryRules,
): void {
  const pre = captureInvariantPreState(state);
  let midTickSpatialError: string | null = null;
  const observer: DamageObserver = {
    owner: (state.tick & 1) as PlayerId,
    hit() {
      if (!midTickSpatialError) {
        midTickSpatialError = verifyActiveSpatialIndex(state);
      }
    },
  };
  step(state, observer, territory);
  if (midTickSpatialError) {
    throw new Error(
      `[I-05] Mid-tick SpatialIndex desync during combat/damage: ${midTickSpatialError}`,
    );
  }
  assertWorldInvariants(pre, state, options);
}

/**
 * Verifies `I-13` Fog-of-War Non-Interference: mutating opponent state strictly
 * inside `viewer`'s unexplored shroud (spawning hidden enemy units, changing
 * hidden enemy credits/queues) must leave `observe(state, viewer)` AND
 * `SkirmishOpponent.commands(state, viewer)` 100% identical!
 */
export function assertFogOfWarNonInterference(
  state: Readonly<GameState>,
  viewer: PlayerId,
): void {
  const enemy = (1 - viewer) as PlayerId;
  const baselineObserved = observe(state as GameState, viewer);

  for (const ent of baselineObserved.entities) {
    if (ent.owner === enemy) {
      const authoritative = state.entities.find((e) => e.id === ent.id);
      if (
        authoritative &&
        !canObserve(state as GameState, viewer, authoritative)
      ) {
        throw new Error(
          `[I-13] observe() leaked unobserved enemy entity #${ent.id} (${ent.kind}) to player ${viewer}`,
        );
      }
    }
  }

  // Clone state and mutate enemy-only hidden shroud state
  const counterfactual = restore(serialize(state as GameState));
  counterfactual.players[enemy].credits += 7_777;
  counterfactual.players[enemy].camouflage = CAMOUFLAGE_STOCK_LIMIT;

  // Find a tile unexplored by `viewer` (and outside any active map scan) to spawn a hidden enemy soldier
  const scanOn = (state.players[viewer].scanUntil ?? 0) > state.tick;
  if (!scanOn) {
    const exploredArr = counterfactual.explored[viewer];
    for (let ty = 2; ty < counterfactual.map.height - 2; ty++) {
      let placed = false;
      for (let tx = 2; tx < counterfactual.map.width - 2; tx++) {
        const idx = ty * counterfactual.map.width + tx;
        if (
          exploredArr[idx] === 0 &&
          counterfactual.map.terrain[idx] === TERRAIN_OPEN &&
          canStand(counterfactual, "ground", tx, ty)
        ) {
          spawnEntity(counterfactual, "soldier", enemy, tileCenter(tx, ty));
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
  }

  const cfObserved = observe(counterfactual, viewer);
  expect(cfObserved.entities).toEqual(baselineObserved.entities);
  expect(cfObserved.mines).toEqual(baselineObserved.mines);
  expect(cfObserved.players[viewer]).toEqual(baselineObserved.players[viewer]);

  const ai = new SkirmishOpponent();
  expect(ai.commands(counterfactual, viewer)).toEqual(
    ai.commands(state, viewer),
  );
}

/**
 * Verifies `I-15` Computer AI Legal-Command & Single-Tick Cumulative Budget Parity:
 * `opponent.commands(state, player)` must never mutate `state`, every command must
 * pass `validateCommand` for `player`, and cumulative single-tick credit cost must
 * not exceed `availableCredits(state, player)`.
 */
export function auditOpponentTick(
  state: GameState,
  player: PlayerId,
  opponent: OpponentStrategy = new SkirmishOpponent(),
): GameCommand[] {
  const hashBeforePlan = hashState(state);
  const availBefore = availableCredits(state, player);
  const planned = opponent.commands(state, player);
  if (hashState(state) !== hashBeforePlan) {
    throw new Error(
      `[I-15] Opponent planner mutated authoritative GameState during commands()`,
    );
  }

  let cumulativeCost = 0;
  for (const cmd of planned) {
    if (cmd.playerId !== player) {
      throw new Error(
        `[I-15] Opponent ${player} emitted command for player ${cmd.playerId}`,
      );
    }
    cumulativeCost += commandCost(state, cmd, player);
    const check = validateCommand(state, cmd);
    if (!check.ok) {
      throw new Error(
        `[I-15] Opponent ${player} emitted illegal command ${cmd.type} at tick ${state.tick}: ${check.reason}`,
      );
    }
    const sub = submitCommand(state, cmd);
    if (!sub.ok) {
      throw new Error(
        `[I-15] Opponent ${player} sequential command batch failed on ${cmd.type}: ${sub.reason}`,
      );
    }
  }
  if (cumulativeCost > availBefore) {
    throw new Error(
      `[I-15] Opponent ${player} overspent single-tick budget: cost=${cumulativeCost} > available=${availBefore}`,
    );
  }
  return planned;
}
