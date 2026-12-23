import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  DEFINITIONS,
  TERRAIN_OPEN,
  TERRAIN_WATER,
  UNIT_KINDS,
  availableInMode,
  producerKindOf,
  tileCenter,
} from "@bac/content";
import {
  DIFFICULTIES,
  TILE,
  type BattlefieldId,
  type GameCommand,
  type GameMode,
  type GameState,
  type PlayerId,
  type UnitKind,
} from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  revealVision,
  serialize,
  spatialIndexFor,
  spawnEntity,
  step,
  submitCommand,
  withSpatialIndex,
} from "@bac/simulation";
import {
  assertFogOfWarNonInterference,
  assertWorldInvariants,
  auditOpponentTick,
  stepWithInvariants,
} from "./world-invariants";

/** Compact deterministic xorshift32 PRNG for reproducible property runs (zero Math.random). */
class SeededRng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }
  nextUint32(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s;
  }
  int(min: number, maxInclusive: number): number {
    if (maxInclusive <= min) return min;
    return min + (this.nextUint32() % (maxInclusive - min + 1));
  }
  pick<T>(items: readonly T[]): T {
    return items[this.nextUint32() % items.length]!;
  }
}

export type HarnessAction =
  | { kind: "advance"; ticks: number }
  | { kind: "ai_tick"; player: PlayerId }
  | { kind: "snapshot_roundtrip" }
  | { kind: "player_cmd"; command: unknown; adversarial: boolean };

function generateActionForState(
  state: Readonly<GameState>,
  rng: SeededRng,
): HarnessAction {
  const roll = rng.int(1, 100);
  if (roll <= 25) {
    return { kind: "advance", ticks: rng.int(1, 6) };
  }
  if (roll <= 45) {
    return { kind: "ai_tick", player: rng.int(0, 1) as PlayerId };
  }
  if (roll <= 53) {
    return { kind: "snapshot_roundtrip" };
  }

  const owner = rng.int(0, 1) as PlayerId;
  const enemy = (1 - owner) as PlayerId;

  // 20% adversarial fuzz commands (wrong owner, NaN/negative coords, duplicate IDs, out-of-window ticks)
  if (roll <= 73) {
    const enemyEnt = state.entities.find((e) => e.owner === enemy);
    const ownUnits = state.entities.filter(
      (e) => e.owner === owner && DEFINITIONS[e.kind].category === "unit",
    );
    const advChoice = rng.int(0, 4);
    if (advChoice === 0 && enemyEnt) {
      return {
        kind: "player_cmd",
        adversarial: true,
        command: {
          playerId: owner,
          tick: state.tick,
          type: "stop",
          entityIds: [enemyEnt.id],
        },
      };
    }
    if (advChoice === 1 && ownUnits.length > 0) {
      return {
        kind: "player_cmd",
        adversarial: true,
        command: {
          playerId: owner,
          tick: state.tick,
          type: "move",
          entityIds: [ownUnits[0]!.id],
          destination: { x: -500, y: Number.NaN },
        },
      };
    }
    if (advChoice === 2 && ownUnits.length > 0) {
      return {
        kind: "player_cmd",
        adversarial: true,
        command: {
          playerId: owner,
          tick: state.tick + 5_000,
          type: "stop",
          entityIds: [ownUnits[0]!.id],
        },
      };
    }
    if (advChoice === 3 && ownUnits.length > 0) {
      return {
        kind: "player_cmd",
        adversarial: true,
        command: {
          playerId: owner,
          tick: state.tick,
          type: "board",
          entityIds: [ownUnits[0]!.id, ownUnits[0]!.id],
          transportId: ownUnits[0]!.id,
        },
      };
    }
    return {
      kind: "player_cmd",
      adversarial: true,
      command: {
        playerId: owner,
        tick: state.tick - 1,
        type: "produce",
        headquartersId: 999_999,
        kind: "not-a-unit",
      },
    };
  }

  // State-aware legal/boundary player commands
  const hq = headquarters(state as GameState, owner);
  const ownUnits = state.entities.filter(
    (e) =>
      e.owner === owner &&
      e.health > 0 &&
      !e.tunnel &&
      DEFINITIONS[e.kind].category === "unit",
  );
  const lead = rng.int(0, 1) === 0 ? 0 : rng.int(1, 15);
  const cmdChoice = rng.int(0, 5);

  if (cmdChoice === 0 && hq) {
    const mode = state.mode ?? "skirmish";
    const candidates = UNIT_KINDS.filter(
      (k): k is UnitKind =>
        availableInMode(k, mode) && producerKindOf(k) === "headquarters",
    );
    return {
      kind: "player_cmd",
      adversarial: false,
      command: {
        playerId: owner,
        tick: state.tick + lead,
        type: "produce",
        headquartersId: hq.id,
        kind: rng.pick(candidates),
      } satisfies GameCommand,
    };
  }
  if (cmdChoice === 1 && ownUnits.length > 0) {
    const sub = ownUnits.slice(0, rng.int(1, Math.min(3, ownUnits.length)));
    const tx = rng.int(3, state.map.width - 4);
    const ty = rng.int(3, state.map.height - 4);
    return {
      kind: "player_cmd",
      adversarial: false,
      command: {
        playerId: owner,
        tick: state.tick + lead,
        type: rng.int(0, 1) === 0 ? "move" : "attack-move",
        entityIds: sub.map((u) => u.id),
        destination: tileCenter(tx, ty),
      } satisfies GameCommand,
    };
  }
  if (cmdChoice === 2 && ownUnits.length > 0) {
    const sub = ownUnits.slice(0, rng.int(1, Math.min(3, ownUnits.length)));
    return {
      kind: "player_cmd",
      adversarial: false,
      command: {
        playerId: owner,
        tick: state.tick,
        type: rng.pick(["stop", "hold-position", "scatter"] as const),
        entityIds: sub.map((u) => u.id),
      } satisfies GameCommand,
    };
  }
  if (cmdChoice === 3 && hq && hq.queue.length > 0) {
    return {
      kind: "player_cmd",
      adversarial: false,
      command: {
        playerId: owner,
        tick: state.tick,
        type: "cancel",
        headquartersId: hq.id,
        productionId: rng.pick(hq.queue).id,
      } satisfies GameCommand,
    };
  }
  if (cmdChoice === 4 && hq) {
    return {
      kind: "player_cmd",
      adversarial: false,
      command: {
        playerId: owner,
        tick: state.tick,
        type: "scan",
        headquartersId: hq.id,
      } satisfies GameCommand,
    };
  }
  const sold = ownUnits[0];
  return {
    kind: "player_cmd",
    adversarial: false,
    command: sold
      ? ({
          playerId: owner,
          tick: state.tick,
          type: "patrol",
          entityIds: [sold.id],
          destination: tileCenter(
            rng.int(4, state.map.width - 5),
            rng.int(4, state.map.height - 5),
          ),
        } satisfies GameCommand)
      : { playerId: owner, tick: state.tick, type: "stop", entityIds: [] },
  };
}

const PROPERTY_PRESETS: readonly {
  readonly battlefield: BattlefieldId;
  readonly mode: GameMode;
}[] = [
  { battlefield: "verdant-divide", mode: "skirmish" },
  { battlefield: "copper-spring", mode: "skirmish" },
  { battlefield: "alpine-spring", mode: "skirmish" },
  { battlefield: "tidal-reach", mode: "naval" },
];

function executeActionSequence(
  seed: number,
  battlefield: BattlefieldId,
  mode: GameMode,
  actions: readonly HarnessAction[],
): GameState {
  let state = createGame(
    seed,
    battlefield,
    mode,
    DIFFICULTIES[seed % DIFFICULTIES.length]!,
  );
  assertWorldInvariants(null, state);
  const ai = new SkirmishOpponent();

  for (const act of actions) {
    if (state.outcome !== "playing") break;
    if (act.kind === "advance") {
      for (let i = 0; i < act.ticks && state.outcome === "playing"; i++) {
        stepWithInvariants(state);
      }
    } else if (act.kind === "ai_tick") {
      auditOpponentTick(state, act.player, ai);
      stepWithInvariants(state);
    } else if (act.kind === "snapshot_roundtrip") {
      const snap = serialize(state);
      const restored = restore(snap);
      if (hashState(restored) !== hashState(state)) {
        throw new Error(
          `[I-16] Mid-sequence snapshot hash mismatch at tick ${state.tick}`,
        );
      }
      state = restored;
    } else {
      const beforeHash = hashState(state);
      const res = submitCommand(state, act.command);
      if (act.adversarial && res.ok) {
        throw new Error(
          `Adversarial command unexpectedly accepted: ${JSON.stringify(act.command)}`,
        );
      }
      if (!res.ok && hashState(state) !== beforeHash) {
        throw new Error(
          `Rejected command mutated GameState: ${JSON.stringify(act.command)}`,
        );
      }
    }
  }
  assertWorldInvariants(null, state, { checkSerialization: true });
  return state;
}

/**
 * Pure-TypeScript delta-debugging counterexample shrinker: reduces any failing
 * `HarnessAction[]` sequence to a minimal reproducing subsequence (#1044).
 */
export function shrinkActionSequence(
  actions: readonly HarnessAction[],
  predicateFails: (candidate: readonly HarnessAction[]) => boolean,
): HarnessAction[] {
  let current = [...actions];
  let chunkSize = Math.max(1, Math.floor(current.length / 2));
  while (chunkSize >= 1 && current.length > 1) {
    let reduced = false;
    for (let i = 0; i < current.length; i += chunkSize) {
      const candidate = [
        ...current.slice(0, i),
        ...current.slice(i + chunkSize),
      ];
      if (candidate.length > 0 && predicateFails(candidate)) {
        current = candidate;
        reduced = true;
        break;
      }
    }
    if (!reduced) {
      if (chunkSize === 1) break;
      chunkSize = Math.max(1, Math.floor(chunkSize / 2));
    } else {
      chunkSize = Math.min(chunkSize, Math.max(1, current.length - 1));
    }
  }
  return current;
}

describe("WorldInvariantOracle, Stateful Property Runner & Metamorphic Suites (#1044)", () => {
  it("holds all 16 system invariants across seeded stateful + adversarial runs (skirmish & naval)", () => {
    const rawRuns = Number(process.env.BAC_VERIFY_RUNS ?? "10");
    const numRuns =
      Number.isFinite(rawRuns) && rawRuns >= 4 ? Math.min(500, rawRuns) : 10;
    const stepsPerRun = 18;

    for (let runIdx = 0; runIdx < numRuns; runIdx++) {
      const seed = 20261223 + runIdx * 977;
      const { battlefield, mode } =
        PROPERTY_PRESETS[runIdx % PROPERTY_PRESETS.length]!;
      const rng = new SeededRng(seed);

      // Generate the state-guided action trace while verifying step-by-step
      let probeState = createGame(
        seed,
        battlefield,
        mode,
        DIFFICULTIES[seed % DIFFICULTIES.length]!,
      );
      const recordedActions: HarnessAction[] = [];
      const ai = new SkirmishOpponent();

      try {
        assertWorldInvariants(null, probeState);
        for (
          let stepIdx = 0;
          stepIdx < stepsPerRun && probeState.outcome === "playing";
          stepIdx++
        ) {
          const act = generateActionForState(probeState, rng);
          recordedActions.push(act);
          if (act.kind === "advance") {
            for (
              let i = 0;
              i < act.ticks && probeState.outcome === "playing";
              i++
            ) {
              stepWithInvariants(probeState);
            }
          } else if (act.kind === "ai_tick") {
            auditOpponentTick(probeState, act.player, ai);
            stepWithInvariants(probeState);
          } else if (act.kind === "snapshot_roundtrip") {
            const restored = restore(serialize(probeState));
            expect(hashState(restored)).toBe(hashState(probeState));
            probeState = restored;
          } else {
            const snapHash = hashState(probeState);
            const res = submitCommand(probeState, act.command);
            if (act.adversarial && res.ok) {
              throw new Error(
                `Adversarial command accepted: ${JSON.stringify(act.command)}`,
              );
            }
            if (!res.ok && hashState(probeState) !== snapHash) {
              throw new Error(
                `Rejected command mutated state: ${JSON.stringify(act.command)}`,
              );
            }
          }
        }
        assertWorldInvariants(null, probeState, { checkSerialization: true });
      } catch (err) {
        const shrunk = shrinkActionSequence(recordedActions, (cand) => {
          try {
            executeActionSequence(seed, battlefield, mode, cand);
            return false;
          } catch {
            return true;
          }
        });
        throw new Error(
          `Property failure on seed=${seed} (${battlefield}/${mode}), shrunk from ${recordedActions.length} to ${shrunk.length} action(s): ${JSON.stringify(shrunk)}\nCause: ${(err as Error).message}`,
        );
      }
    }
  });

  it("proves Fog-of-War Non-Interference and Mid-Flight Snapshot Slicing equivalence", () => {
    for (const liveSight of [false, true]) {
      const continuous = createGame(
        8801,
        "verdant-divide",
        "skirmish",
        "hard",
        "standard",
        liveSight,
      );
      const ai = new SkirmishOpponent();

      for (let t = 0; t < 20; t++) {
        for (const p of [0, 1] as PlayerId[])
          auditOpponentTick(continuous, p, ai);
        stepWithInvariants(continuous);
      }

      assertFogOfWarNonInterference(continuous, 0);
      assertFogOfWarNonInterference(continuous, 1);

      // Slice execution via serialize -> restore at two mid-flight checkpoints and verify identical final hash
      const sliced = restore(serialize(continuous));
      for (let t = 0; t < 30; t++) {
        for (const p of [0, 1] as PlayerId[]) {
          for (const c of ai.commands(continuous, p))
            submitCommand(continuous, c);
          for (const c of ai.commands(sliced, p)) submitCommand(sliced, c);
        }
        step(continuous);
        step(sliced);
        if (t === 14) {
          const midReload = restore(serialize(sliced));
          expect(hashState(midReload)).toBe(hashState(sliced));
        }
      }
      expect(hashState(sliced)).toBe(hashState(continuous));
    }
  });

  it("catches synthetic historical defect classes (#847 SpatialIndex desync, #688 water footing/Iron Curtain, #1044 shrinker)", () => {
    // 1. Shrinker reduces a 12-action sequence down to the exact failing action
    const dummySeq: HarnessAction[] = Array.from({ length: 12 }, (_, i) => ({
      kind: "advance",
      ticks: i === 7 ? 999 : 1,
    }));
    const shrunk = shrinkActionSequence(dummySeq, (cand) =>
      cand.some((a) => a.kind === "advance" && a.ticks === 999),
    );
    expect(shrunk).toEqual([{ kind: "advance", ticks: 999 }]);

    // 2. #847 / #1003 class: mutating entity world coords inside active withSpatialIndex without relocateEntity -> caught immediately by I-05!
    const s1 = createGame(501);
    const unit = spawnEntity(s1, "soldier", 0, tileCenter(12, 12));
    expect(() =>
      withSpatialIndex(s1, () => {
        unit.x += TILE * 4; // Missing relocateEntity(s1, unit)!
        assertWorldInvariants(null, s1);
      }),
    ).toThrow(/\[I-05\] Active SpatialIndex desync/);

    // 2b. Reverse ghost-bucket corruption: stale entity reference left in old bucket -> caught immediately by I-05!
    expect(() =>
      withSpatialIndex(s1, () => {
        const idx = spatialIndexFor(s1)!;
        idx.unitBuckets[0] = [unit];
        assertWorldInvariants(null, s1);
      }),
    ).toThrow(/\[I-05\] Active SpatialIndex desync.*Stale entity/);

    // 2c. Exact upper world boundary `x === width * TILE` -> caught immediately by I-04!
    const sBounds = createGame(504);
    const edgeUnit = spawnEntity(sBounds, "aircraft", 0, tileCenter(10, 10));
    edgeUnit.x = sBounds.map.width * TILE;
    expect(() => assertWorldInvariants(null, sBounds)).toThrow(/\[I-04\]/);

    // 3. #688 class: Iron Curtain unit left alive on unbridged water tile -> caught immediately by I-05/I-12!
    const s2 = createGame(502);
    s2.map.terrain[20 * s2.map.width + 20] = TERRAIN_WATER;
    const stranded = spawnEntity(s2, "tank", 0, tileCenter(20, 20));
    stranded.ironCurtain = true;
    revealVision(s2);
    expect(() => assertWorldInvariants(null, s2)).toThrow(/\[I-05\/I-12\]/);

    // 4. Shield-bypass bug class: health reduced while positive shield remains intact -> caught immediately by I-06!
    const s3Prev = createGame(503);
    const shielded = spawnEntity(
      s3Prev,
      "shielded-sentinel",
      0,
      tileCenter(14, 14),
    );
    s3Prev.map.terrain[14 * s3Prev.map.width + 14] = TERRAIN_OPEN;
    const s3Next = restore(serialize(s3Prev));
    const nextShielded = s3Next.entities.find((e) => e.id === shielded.id)!;
    nextShielded.health -= 10; // Bypassed positive shield!
    expect(() => assertWorldInvariants(s3Prev, s3Next)).toThrow(/\[I-06\]/);
  });
});
