import { playLaboratory } from "@bac/computer-ai";
import {
  DEFAULT_BATTLEFIELD,
  DEFINITIONS,
  LABORATORY_SQUAD_LIMIT,
  LABORATORY_TICK_LIMIT,
  QUEUE_LIMIT,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  TERRITORY,
  domainOf,
  isHarvester,
  isLaboratoryKind,
  laboratorySlot,
  laboratorySquadCost,
  producerKindOf,
  tileCenter,
  validateTerritory,
  type TerritoryRules,
} from "@bac/content";
import {
  DEFAULT_DIFFICULTY,
  TICKS_PER_SECOND,
  TILE,
  type BattlefieldId,
  type Difficulty,
  type GameCommand,
  type GameMode,
  type GameState,
  type OpponentStrategy,
  type OpeningKind,
  type PlayerId,
  type Point,
  type StrategicObjectivesSetting,
  type UnitKind,
} from "@bac/shared";
import {
  availableCredits,
  createGame,
  createLaboratory,
  depositOpenTo,
  distance,
  headquarters,
  isUnit,
  laboratoryResult,
  observe,
  other,
  productionPrice,
  revealVision,
  spawnEntity,
  startTerritory,
  step,
  submitCommand,
} from "@bac/simulation";
import { assertWorldInvariants } from "./world-invariants";

export type MatchPhaseId = "early" | "mid" | "late" | "endgame";

export const MATCH_PHASE_WINDOWS: readonly {
  readonly id: MatchPhaseId;
  readonly startTick: number;
  readonly endTickExclusive: number;
}[] = [
  { id: "early", startTick: 0, endTickExclusive: 120 * TICKS_PER_SECOND },
  {
    id: "mid",
    startTick: 120 * TICKS_PER_SECOND,
    endTickExclusive: 300 * TICKS_PER_SECOND,
  },
  {
    id: "late",
    startTick: 300 * TICKS_PER_SECOND,
    endTickExclusive: 540 * TICKS_PER_SECOND,
  },
  {
    id: "endgame",
    startTick: 540 * TICKS_PER_SECOND,
    endTickExclusive: Number.POSITIVE_INFINITY,
  },
];

export interface PhaseCreditWindow {
  readonly samples: number;
  readonly meanFloatingCredits: number;
  readonly peakFloatingCredits: number;
}

export interface PlayerMatchTelemetry {
  readonly firstHarvestDeliveryTick: number | null;
  readonly firstUnitProducedTick: number | null;
  readonly firstCombatDamageTick: number | null;
  readonly gatheredCredits: number;
  readonly lostEntities: number;
  readonly producedEntities: number;
  readonly rejectedCommands: number;
  readonly exploredShareEnd: number;
  readonly territoryShareEnd: number;
  readonly objectivesHeldEnd: number;
  readonly shannonDiversityEntropy: number;
  readonly peakCombatUnitCounts: Readonly<Partial<Record<UnitKind, number>>>;
  readonly phaseCredits: Readonly<Record<MatchPhaseId, PhaseCreditWindow>>;
}

export interface SingleMatchRecord {
  readonly seed: number;
  readonly swapped: boolean;
  readonly outcome: GameState["outcome"];
  readonly policyAOutcome: "win" | "loss" | "draw";
  readonly endTick: number;
  readonly policyASeat: PlayerId;
  readonly policyATelemetry: PlayerMatchTelemetry;
  readonly policyBTelemetry: PlayerMatchTelemetry;
}

export interface PairedArenaOptions {
  readonly seeds: readonly number[];
  readonly policyA: OpponentStrategy;
  readonly policyB: OpponentStrategy;
  readonly battlefield?: BattlefieldId;
  readonly mode?: GameMode;
  readonly difficulty?: Difficulty;
  readonly opening?: OpeningKind;
  readonly liveSight?: boolean;
  readonly objectivesSetting?: StrategicObjectivesSetting;
  readonly territoryOverrides?: Partial<TerritoryRules>;
  readonly maxTicks?: number;
  /** When set (> 0), verifies `assertWorldInvariants` every N ticks and at match end. */
  readonly checkInvariantsEveryTicks?: number;
}

export interface PairedArenaReport {
  readonly totalMatches: number;
  readonly policyAWins: number;
  readonly policyBWins: number;
  readonly draws: number;
  readonly policyAScoreRate: number;
  readonly blueSeatWins: number;
  readonly redSeatWins: number;
  readonly sideSwapFairnessDelta: number;
  readonly stalemateRate: number;
  readonly meanPolicyAExploredShareEnd: number;
  readonly meanPolicyBExploredShareEnd: number;
  readonly meanPolicyATerritoryShareEnd: number;
  readonly meanPolicyBTerritoryShareEnd: number;
  readonly meanPolicyADiversityEntropy: number;
  readonly meanPolicyBDiversityEntropy: number;
  readonly matches: readonly SingleMatchRecord[];
}

function phaseForTick(tick: number): MatchPhaseId {
  for (const w of MATCH_PHASE_WINDOWS) {
    if (tick >= w.startTick && tick < w.endTickExclusive) return w.id;
  }
  return "endgame";
}

function computeShannonEntropy(counts: ReadonlyMap<UnitKind, number>): number {
  let total = 0;
  for (const v of counts.values()) total += v;
  if (total <= 0) return 0;
  let h = 0;
  for (const v of counts.values()) {
    if (v <= 0) continue;
    const p = v / total;
    h -= p * Math.log(p);
  }
  return Math.round(h * 10_000) / 10_000;
}

function territoryShares(state: Readonly<GameState>): [number, number] {
  const owners = state.territory?.owner;
  if (!owners || owners.length === 0) return [0, 0];
  let blue = 0;
  let red = 0;
  for (const o of owners) {
    if (o === 0) blue++;
    else if (o === 1) red++;
  }
  return [
    Math.round((blue * 1000) / owners.length) / 10,
    Math.round((red * 1000) / owners.length) / 10,
  ];
}

function exploredShare(state: Readonly<GameState>, player: PlayerId): number {
  const exp = state.explored[player];
  if (!exp || exp.length === 0) return 0;
  let seen = 0;
  for (const cell of exp) {
    if (cell > 0) seen++;
  }
  return Math.round((seen * 1000) / exp.length) / 10;
}

class TelemetryTracker {
  private firstDelivery: [number | null, number | null] = [null, null];
  private firstProduced: [number | null, number | null] = [null, null];
  private firstCombat: [number | null, number | null] = [null, null];
  private rejected: [number, number] = [0, 0];
  private readonly peakCounts: [Map<UnitKind, number>, Map<UnitKind, number>] =
    [new Map(), new Map()];
  private readonly creditSums: [
    Record<MatchPhaseId, { sum: number; count: number; peak: number }>,
    Record<MatchPhaseId, { sum: number; count: number; peak: number }>,
  ] = [this.initBuckets(), this.initBuckets()];

  recordRejection(player: PlayerId): void {
    this.rejected[player] += 1;
  }

  private initBuckets(): Record<
    MatchPhaseId,
    { sum: number; count: number; peak: number }
  > {
    return {
      early: { sum: 0, count: 0, peak: 0 },
      mid: { sum: 0, count: 0, peak: 0 },
      late: { sum: 0, count: 0, peak: 0 },
      endgame: { sum: 0, count: 0, peak: 0 },
    };
  }

  sample(state: Readonly<GameState>): void {
    const tick = state.tick;
    const phase = phaseForTick(tick);
    const liveCombatCounts: [Map<UnitKind, number>, Map<UnitKind, number>] = [
      new Map(),
      new Map(),
    ];
    const damagedSeen: [boolean, boolean] = [false, false];

    for (const ent of state.entities) {
      if (ent.health < ent.maxHealth || ent.shield < ent.maxShield) {
        damagedSeen[ent.owner] = true;
      }
      if (
        ent.health > 0 &&
        DEFINITIONS[ent.kind].category === "unit" &&
        DEFINITIONS[ent.kind].behavior === "combat"
      ) {
        const k = ent.kind as UnitKind;
        const m = liveCombatCounts[ent.owner];
        m.set(k, (m.get(k) ?? 0) + 1);
      }
    }

    for (const p of [0, 1] as const) {
      const pl = state.players[p];
      if (this.firstDelivery[p] === null && pl.gathered > 0) {
        this.firstDelivery[p] = tick;
      }
      if (this.firstProduced[p] === null && pl.produced > 0) {
        this.firstProduced[p] = tick;
      }
      if (this.firstCombat[p] === null && (damagedSeen[p] || pl.lost > 0)) {
        this.firstCombat[p] = tick;
      }

      for (const [k, cnt] of liveCombatCounts[p]) {
        const prevPeak = this.peakCounts[p].get(k) ?? 0;
        if (cnt > prevPeak) this.peakCounts[p].set(k, cnt);
      }

      if (tick % TICKS_PER_SECOND === 0) {
        const b = this.creditSums[p][phase];
        b.sum += pl.credits;
        b.count += 1;
        if (pl.credits > b.peak) b.peak = pl.credits;
      }
    }
  }

  finalize(state: Readonly<GameState>, player: PlayerId): PlayerMatchTelemetry {
    const shares = territoryShares(state);
    const pl = state.players[player];
    const phaseCredits = {} as Record<MatchPhaseId, PhaseCreditWindow>;
    for (const w of MATCH_PHASE_WINDOWS) {
      const b = this.creditSums[player][w.id];
      phaseCredits[w.id] = {
        samples: b.count,
        meanFloatingCredits:
          b.count > 0 ? Math.round((b.sum / b.count) * 10) / 10 : 0,
        peakFloatingCredits: b.peak,
      };
    }
    const peakRecord: Partial<Record<UnitKind, number>> = {};
    for (const [k, v] of this.peakCounts[player]) {
      peakRecord[k] = v;
    }
    const objectivesHeldEnd = (state.objectives ?? []).filter(
      (o) => o.owner === player,
    ).length;
    return {
      firstHarvestDeliveryTick: this.firstDelivery[player],
      firstUnitProducedTick: this.firstProduced[player],
      firstCombatDamageTick: this.firstCombat[player],
      gatheredCredits: pl.gathered,
      lostEntities: pl.lost,
      producedEntities: pl.produced,
      rejectedCommands: this.rejected[player],
      exploredShareEnd: exploredShare(state, player),
      territoryShareEnd: shares[player],
      objectivesHeldEnd,
      shannonDiversityEntropy: computeShannonEntropy(this.peakCounts[player]),
      peakCombatUnitCounts: peakRecord,
      phaseCredits,
    };
  }
}

function runSingleHeadlessMatch(params: {
  seed: number;
  swapped: boolean;
  bluePolicy: OpponentStrategy;
  redPolicy: OpponentStrategy;
  battlefield?: BattlefieldId;
  mode: GameMode;
  difficulty: Difficulty;
  opening: OpeningKind;
  liveSight: boolean;
  objectivesSetting: StrategicObjectivesSetting;
  territoryRules: TerritoryRules;
  hasTerritoryOverride: boolean;
  maxTicks: number;
  checkInvariantsEveryTicks: number;
}): SingleMatchRecord {
  const state = createGame(
    params.seed,
    params.battlefield,
    params.mode,
    params.difficulty,
    params.opening,
    params.liveSight,
    params.objectivesSetting,
  );
  if (params.hasTerritoryOverride) {
    state.territory = startTerritory(state, params.territoryRules);
    if (state.liveSight) {
      state.rememberedTerritory = [
        [...state.territory.owner],
        [...state.territory.owner],
      ];
    }
  }
  if (params.checkInvariantsEveryTicks > 0) {
    assertWorldInvariants(null, state);
  }
  const tracker = new TelemetryTracker();
  tracker.sample(state);

  const policies: [OpponentStrategy, OpponentStrategy] = [
    params.bluePolicy,
    params.redPolicy,
  ];

  while (state.tick < params.maxTicks && state.outcome === "playing") {
    for (const p of [0, 1] as const) {
      for (const cmd of policies[p].commands(state, p)) {
        const sub = submitCommand(state, cmd);
        if (!sub.ok) tracker.recordRejection(p);
      }
    }
    step(state, undefined, params.territoryRules);
    tracker.sample(state);
    if (
      params.checkInvariantsEveryTicks > 0 &&
      state.tick % params.checkInvariantsEveryTicks === 0
    ) {
      assertWorldInvariants(null, state);
    }
  }
  if (params.checkInvariantsEveryTicks > 0) {
    assertWorldInvariants(null, state, { checkSerialization: true });
  }

  const policyASeat: PlayerId = params.swapped ? 1 : 0;
  const policyBSeat: PlayerId = other(policyASeat);
  const policyAOutcome: "win" | "loss" | "draw" =
    state.outcome === "playing" || state.outcome === "draw"
      ? "draw"
      : (state.outcome === "blue" && policyASeat === 0) ||
          (state.outcome === "red" && policyASeat === 1)
        ? "win"
        : "loss";

  return {
    seed: params.seed,
    swapped: params.swapped,
    outcome: state.outcome,
    policyAOutcome,
    endTick: state.tick,
    policyASeat,
    policyATelemetry: tracker.finalize(state, policyASeat),
    policyBTelemetry: tracker.finalize(state, policyBSeat),
  };
}

/**
 * Runs paired side-swapped matches (`A as Blue vs B as Red` and `B as Blue vs A as Red`)
 * on identical random seeds with in-memory ablation support and multi-phase telemetry (#1044).
 */
export function runPairedArena(options: PairedArenaOptions): PairedArenaReport {
  if (options.seeds.length === 0) {
    throw new RangeError("runPairedArena requires at least one seed");
  }
  const mode = options.mode ?? "skirmish";
  const difficulty = options.difficulty ?? DEFAULT_DIFFICULTY;
  const opening = options.opening ?? "standard";
  const liveSight = options.liveSight ?? false;
  const objectivesSetting = options.objectivesSetting ?? "recommended";
  const maxTicks = options.maxTicks ?? 12_000;
  const checkInvariantsEveryTicks = options.checkInvariantsEveryTicks ?? 0;
  const hasTerritoryOverride = Boolean(options.territoryOverrides);

  const territoryRules: TerritoryRules = options.territoryOverrides
    ? {
        ...TERRITORY,
        ...options.territoryOverrides,
        presence: {
          ...TERRITORY.presence,
          ...(options.territoryOverrides.presence ?? {}),
        },
      }
    : TERRITORY;
  validateTerritory(territoryRules);

  const matches: SingleMatchRecord[] = [];
  for (const seed of options.seeds) {
    for (const swapped of [false, true]) {
      matches.push(
        runSingleHeadlessMatch({
          seed,
          swapped,
          bluePolicy: swapped ? options.policyB : options.policyA,
          redPolicy: swapped ? options.policyA : options.policyB,
          battlefield: options.battlefield,
          mode,
          difficulty,
          opening,
          liveSight,
          objectivesSetting,
          territoryRules,
          hasTerritoryOverride,
          maxTicks,
          checkInvariantsEveryTicks,
        }),
      );
    }
  }

  let policyAWins = 0;
  let policyBWins = 0;
  let draws = 0;
  let blueSeatWins = 0;
  let redSeatWins = 0;
  let sumAExp = 0;
  let sumBExp = 0;
  let sumATerr = 0;
  let sumBTerr = 0;
  let sumADiv = 0;
  let sumBDiv = 0;

  for (const m of matches) {
    if (m.policyAOutcome === "win") policyAWins++;
    else if (m.policyAOutcome === "loss") policyBWins++;
    else draws++;

    if (m.outcome === "blue") blueSeatWins++;
    else if (m.outcome === "red") redSeatWins++;

    sumAExp += m.policyATelemetry.exploredShareEnd;
    sumBExp += m.policyBTelemetry.exploredShareEnd;
    sumATerr += m.policyATelemetry.territoryShareEnd;
    sumBTerr += m.policyBTelemetry.territoryShareEnd;
    sumADiv += m.policyATelemetry.shannonDiversityEntropy;
    sumBDiv += m.policyBTelemetry.shannonDiversityEntropy;
  }

  const totalMatches = matches.length;
  return {
    totalMatches,
    policyAWins,
    policyBWins,
    draws,
    policyAScoreRate: (policyAWins + 0.5 * draws) / totalMatches,
    blueSeatWins,
    redSeatWins,
    sideSwapFairnessDelta: Math.abs(blueSeatWins - redSeatWins) / totalMatches,
    stalemateRate: draws / totalMatches,
    meanPolicyAExploredShareEnd: Math.round((sumAExp / totalMatches) * 10) / 10,
    meanPolicyBExploredShareEnd: Math.round((sumBExp / totalMatches) * 10) / 10,
    meanPolicyATerritoryShareEnd:
      Math.round((sumATerr / totalMatches) * 10) / 10,
    meanPolicyBTerritoryShareEnd:
      Math.round((sumBTerr / totalMatches) * 10) / 10,
    meanPolicyADiversityEntropy:
      Math.round((sumADiv / totalMatches) * 10_000) / 10_000,
    meanPolicyBDiversityEntropy:
      Math.round((sumBDiv / totalMatches) * 10_000) / 10_000,
    matches,
  };
}

export interface CounterPairReport {
  readonly squadACost: number;
  readonly squadBCost: number;
  readonly winsA: number;
  readonly winsB: number;
  readonly draws: number;
  readonly dominanceIndexA: number;
  readonly valueDestroyedByA: number;
  readonly valueLostByA: number;
  readonly costEfficiencyA: number;
}

function remainingSquadCreditValue(
  state: Readonly<GameState>,
  owner: PlayerId,
): number {
  let remaining = 0;
  for (const ent of state.entities) {
    if (ent.owner !== owner || ent.health <= 0 || !isUnit(ent)) continue;
    const def = DEFINITIONS[ent.kind];
    const totalPool = ent.maxHealth + ent.maxShield;
    const currentPool = ent.health + ent.shield;
    const frac = totalPool > 0 ? currentPool / totalPool : 1;
    remaining += def.cost * frac;
  }
  return remaining;
}

/**
 * Extended open-arena setup for mixed air/anti-air or naval counter matchups
 * that lie outside ground-only `isLaboratoryKind` (#629, #1044).
 */
function runExtendedCounterFight(
  blueSquad: readonly UnitKind[],
  redSquad: readonly UnitKind[],
  maxTicks = LABORATORY_TICK_LIMIT,
): { state: GameState; outcome: GameState["outcome"] } {
  const allUnits = [...blueSquad, ...redSquad];
  if (
    blueSquad.length === 0 ||
    redSquad.length === 0 ||
    blueSquad.length > LABORATORY_SQUAD_LIMIT ||
    redSquad.length > LABORATORY_SQUAD_LIMIT
  ) {
    throw new RangeError("Invalid counter squad size");
  }
  const hasWater = allUnits.some((k) => domainOf(k) === "water");
  const hasGroundNonAir = allUnits.some(
    (k) =>
      domainOf(k) === "ground" &&
      (DEFINITIONS[k].layer ?? "ground") === "ground",
  );
  if (hasWater && hasGroundNonAir) {
    throw new RangeError(
      "Cannot mix water-domain ships and ground-only units on a single open tile plane",
    );
  }

  const state = createGame(
    2026,
    DEFAULT_BATTLEFIELD,
    "skirmish",
    "normal",
    "standard",
    false,
    "disabled",
  );
  const fillTerrain = hasWater ? TERRAIN_WATER : TERRAIN_OPEN;
  state.map.terrain = Array<number>(state.map.width * state.map.height).fill(
    fillTerrain,
  );
  // Keep distant corner anchor pads dry so anchor HQs keep state.outcome === "playing"
  for (const [hx, hy] of [
    [2, 2],
    [state.map.width - 3, state.map.height - 3],
  ] as const) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        state.map.terrain[(hy + dy) * state.map.width + (hx + dx)] =
          TERRAIN_OPEN;
      }
    }
  }
  state.map.elevation = Array<number>(state.map.width * state.map.height).fill(
    0,
  );
  state.map.deposits = [];
  state.map.vantagePoints = [];
  delete state.map.cableCar;
  state.entities = [];
  state.garrisons = [];
  state.objectives = undefined;
  state.nextId = 1;
  for (const pl of state.players) {
    pl.credits = 0;
    pl.drones = 0;
  }
  spawnEntity(state, "headquarters", 0, tileCenter(2, 2));
  spawnEntity(
    state,
    "headquarters",
    1,
    tileCenter(state.map.width - 3, state.map.height - 3),
  );
  const squads = [blueSquad, redSquad] as const;
  for (const owner of [0, 1] as const) {
    squads[owner].forEach((kind, idx) => {
      const { tileX, tileY } = laboratorySlot(
        owner,
        idx,
        state.map.width,
        state.map.height,
      );
      spawnEntity(state, kind, owner, tileCenter(tileX, tileY));
    });
  }
  revealVision(state);

  const countAlive = (owner: PlayerId) =>
    state.entities.filter((e) => e.owner === owner && e.health > 0 && isUnit(e))
      .length;

  for (let t = 0; t < maxTicks; t++) {
    const bAlive = countAlive(0);
    const rAlive = countAlive(1);
    if (bAlive === 0 || rAlive === 0) break;

    if (state.tick % 10 === 0) {
      for (const p of [0, 1] as const) {
        const myUnits = state.entities
          .filter((e) => e.owner === p && e.health > 0 && isUnit(e))
          .sort((a, b) => a.id - b.id);
        const enemies = state.entities.filter(
          (e) => e.owner !== p && e.health > 0 && isUnit(e),
        );
        if (!myUnits.length || !enemies.length) continue;
        const lead = myUnits[0]!;
        let target = enemies[0]!;
        for (const cand of enemies) {
          const d = distance(lead, cand) - distance(lead, target);
          if (d < 0 || (d === 0 && cand.id < target.id)) target = cand;
        }
        const idle = myUnits.filter((e) => e.order.type === "idle");
        if (idle.length > 0) {
          // Flyers and combat units that reject attack-move fall back to explicit attack
          const sub = submitCommand(state, {
            type: "attack-move",
            playerId: p,
            tick: state.tick,
            entityIds: idle.map((e) => e.id),
            destination: { x: target.x, y: target.y },
          });
          if (!sub.ok) {
            submitCommand(state, {
              type: "attack",
              playerId: p,
              tick: state.tick,
              entityIds: idle.map((e) => e.id),
              targetId: target.id,
            });
          }
        }
      }
    }
    step(state);
    revealVision(state);
  }

  const blueRem = countAlive(0) > 0;
  const redRem = countAlive(1) > 0;
  const outcome: GameState["outcome"] =
    blueRem && !redRem ? "blue" : redRem && !blueRem ? "red" : "draw";
  return { state, outcome };
}

/**
 * Evaluates a unit counter matchup across BOTH side-swapped seatings
 * (`[squadA, squadB]` and `[squadB, squadA]`) so `#343` tick update-order bias cancels out (#1044).
 * Uses `createLaboratory` for pure ground combat squads and an extended open/water
 * arena when air or naval combat units participate.
 */
export function evaluateCounterPair(
  squadA: readonly UnitKind[],
  squadB: readonly UnitKind[],
  maxTicks?: number,
): CounterPairReport {
  const setupDirect = {
    squads: [[...squadA], [...squadB]] as [UnitKind[], UnitKind[]],
  };
  const setupSwapped = {
    squads: [[...squadB], [...squadA]] as [UnitKind[], UnitKind[]],
  };

  const squadACost = laboratorySquadCost(setupDirect, 0);
  const squadBCost = laboratorySquadCost(setupDirect, 1);
  const pureGroundLab =
    squadA.every(isLaboratoryKind) && squadB.every(isLaboratoryKind);

  let winsA = 0;
  let winsB = 0;
  let draws = 0;
  let valueDestroyedByA = 0;
  let valueLostByA = 0;

  for (const [swapped, setup] of [
    [false, setupDirect],
    [true, setupSwapped],
  ] as const) {
    let state: GameState;
    let outcome: GameState["outcome"];
    if (pureGroundLab) {
      state = createLaboratory(setup);
      playLaboratory(state, maxTicks);
      outcome = laboratoryResult(state).outcome;
    } else {
      const ext = runExtendedCounterFight(
        setup.squads[0],
        setup.squads[1],
        maxTicks,
      );
      state = ext.state;
      outcome = ext.outcome;
    }

    const seatA: PlayerId = swapped ? 1 : 0;
    const seatB: PlayerId = other(seatA);

    if (outcome === "blue") {
      if (seatA === 0) winsA++;
      else winsB++;
    } else if (outcome === "red") {
      if (seatA === 1) winsA++;
      else winsB++;
    } else {
      draws++;
    }

    const remA = remainingSquadCreditValue(state, seatA);
    const remB = remainingSquadCreditValue(state, seatB);
    valueDestroyedByA += Math.max(0, squadBCost - remB);
    valueLostByA += Math.max(0, squadACost - remA);
  }

  const costEfficiencyA =
    valueLostByA <= 1e-6 && valueDestroyedByA <= 1e-6
      ? 1
      : valueDestroyedByA / Math.max(1, valueLostByA);

  return {
    squadACost,
    squadBCost,
    winsA,
    winsB,
    draws,
    dominanceIndexA: (winsA - winsB) / 2,
    valueDestroyedByA: Math.round(valueDestroyedByA * 100) / 100,
    valueLostByA: Math.round(valueLostByA * 100) / 100,
    costEfficiencyA: Math.round(costEfficiencyA * 1000) / 1000,
  };
}

function assignIdleHarvesters(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  tick: number,
): GameCommand[] {
  const cmds: GameCommand[] = [];
  const idleHarvs = seen.entities.filter(
    (e) =>
      e.owner === playerId &&
      e.health > 0 &&
      isHarvester(e.kind) &&
      e.order.type === "idle",
  );
  for (const h of idleHarvs) {
    const dep = seen.map.deposits
      .filter(
        (d) => d.amount > 0 && depositOpenTo(seen as GameState, playerId, d),
      )
      .sort((a, b) => distance(a, h) - distance(b, h))[0];
    if (dep) {
      cmds.push({
        type: "harvest",
        playerId,
        tick,
        entityIds: [h.id],
        depositId: dep.id,
      });
    }
  }
  return cmds;
}

/**
 * Degenerate baseline opponent: gathers local crystals and builds defensive
 * sentinels at its home rally without ever scouting or attacking across the map.
 */
export class PassiveTurtlePolicy implements OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId): GameCommand[] {
    if (state.outcome !== "playing" || state.tick % 20 !== 0) return [];
    const seen = observe(state as GameState, playerId);
    const hq = headquarters(seen, playerId);
    if (!hq) return [];

    const cmds: GameCommand[] = assignIdleHarvesters(
      seen,
      playerId,
      state.tick,
    );
    const harvs =
      seen.entities.filter(
        (e) => e.owner === playerId && e.health > 0 && isHarvester(e.kind),
      ).length + hq.queue.filter((q) => isHarvester(q.kind)).length;
    const nextKind: UnitKind = harvs < 2 ? "harvester" : "soldier";
    const price = productionPrice(seen, playerId, nextKind);
    if (hq.queue.length < 2 && availableCredits(seen, playerId) >= price) {
      cmds.push({
        type: "produce",
        playerId,
        tick: state.tick,
        headquartersId: hq.id,
        kind: nextKind,
      });
    }
    return cmds;
  }
}

/**
 * Degenerate baseline opponent: harvests with existing harvesters and spends
 * all credits spamming a single HQ combat `UnitKind`, launching fixed-size waves.
 */
export class MonoUnitSpamPolicy implements OpponentStrategy {
  private readonly unitKind: UnitKind;
  private readonly waveSize: number;

  constructor(unitKind: UnitKind = "soldier", waveSize = 5) {
    if (producerKindOf(unitKind) !== "headquarters") {
      throw new RangeError(
        `MonoUnitSpamPolicy requires an HQ-producible unit kind, got ${unitKind}`,
      );
    }
    this.unitKind = unitKind;
    this.waveSize = Math.max(1, waveSize);
  }

  commands(state: Readonly<GameState>, playerId: PlayerId): GameCommand[] {
    if (state.outcome !== "playing" || state.tick % 15 !== 0) return [];
    const seen = observe(state as GameState, playerId);
    const hq = headquarters(seen, playerId);
    if (!hq) return [];

    const cmds: GameCommand[] = assignIdleHarvesters(
      seen,
      playerId,
      state.tick,
    );
    const price = productionPrice(seen, playerId, this.unitKind);
    if (
      hq.queue.length < QUEUE_LIMIT &&
      availableCredits(seen, playerId) >= price
    ) {
      cmds.push({
        type: "produce",
        playerId,
        tick: state.tick,
        headquartersId: hq.id,
        kind: this.unitKind,
      });
    }

    const idleAttackers = seen.entities.filter(
      (e) =>
        e.owner === playerId &&
        e.health > 0 &&
        e.kind === this.unitKind &&
        e.order.type === "idle",
    );
    if (idleAttackers.length >= this.waveSize) {
      const mirroredEnemy: Point = {
        x: seen.map.width * TILE - hq.x,
        y: seen.map.height * TILE - hq.y,
      };
      cmds.push({
        type: "attack-move",
        playerId,
        tick: state.tick,
        entityIds: idleAttackers.map((e) => e.id),
        destination: mirroredEnemy,
      });
    }
    return cmds;
  }
}
