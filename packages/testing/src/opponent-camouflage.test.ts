import { describe, expect, it } from "vitest";
import { BASE_BLAST_CHARGE_TICKS, tileCenter } from "@bac/content";
import {
  DIFFICULTY_PROFILES,
  MIN_FIGHTERS_FOR_CAMOUFLAGE,
  SkirmishOpponent,
  camouflageSpot,
  planCamouflageGathering,
  regroupAfterBlast,
} from "@bac/computer-ai";
import {
  createGame,
  distance,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import {
  TILE,
  type BattlefieldId,
  type Difficulty,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";

// The computer opponent's camouflage over whole matches (#600): Hard only,
// only where forest is near home, and deterministic.

/**
 * The opponent playing `owner` against an idle side for up to `ticks`,
 * every command accepted. Returns its commands and the highest stock seen.
 */
function play(
  state: GameState,
  owner: PlayerId,
  ticks: number,
  opponent = new SkirmishOpponent(),
) {
  const commands: GameCommand[] = [];
  let peak = 0;
  for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
    for (const command of opponent.commands(state, owner)) {
      expect(submitCommand(state, command)).toEqual({ ok: true });
      commands.push(command);
    }
    peak = Math.max(peak, state.players[owner].camouflage);
    step(state);
  }
  return { commands, peak };
}

const match = (battlefield: BattlefieldId, difficulty: Difficulty) =>
  createGame(2026, battlefield, "skirmish", difficulty);

describe("the opponent's camouflage in a match (#600)", () => {
  it("gathers and spends camouflage on Hard on Verdant Divide", () => {
    expect(DIFFICULTY_PROFILES.hard.useCamouflage).toBe(true);
    const hard = play(match("verdant-divide", "hard"), 1, 3000);
    expect(hard.peak).toBeGreaterThan(0);
    expect(hard.commands.some((c) => c.type === "camouflage")).toBe(true);
  }, 30_000);

  it("never gathers or spends camouflage on Normal on Verdant Divide", () => {
    expect(DIFFICULTY_PROFILES.normal.useCamouflage).toBe(false);
    const normal = match("verdant-divide", "normal");
    const played = play(normal, 1, 3000);
    expect(played.peak).toBe(0);
    expect(played.commands.some((c) => c.type === "camouflage")).toBe(false);
  }, 30_000);

  it("never gives its gatherer a competing order in the same decision", () => {
    const state = match("verdant-divide", "hard");
    const opponent = new SkirmishOpponent();
    let gathers = 0;
    for (let i = 0; i < 3000 && state.outcome === "playing"; i++) {
      const commands = opponent.commands(state, 1);
      const sentinels = new Set(
        state.entities.filter((e) => e.kind === "soldier").map((e) => e.id),
      );
      for (const [index, command] of commands.entries()) {
        if (
          command.type !== "move" ||
          !command.entityIds.every((id) => sentinels.has(id))
        )
          continue;
        const [id] = command.entityIds;
        const elsewhere = commands.filter(
          (other, j) =>
            j !== index &&
            (("entityIds" in other && other.entityIds.includes(id!)) ||
              (other.type === "place-mine" && other.sentinelId === id)),
        );
        expect(elsewhere).toEqual([]);
        gathers++;
      }
      for (const command of commands) submitCommand(state, command);
      step(state);
    }
    expect(gathers).toBeGreaterThan(0);
  }, 30_000);

  it("leaves a Sentinel the post-blast regroup has just ordered home to that order", () => {
    // After an enemy Base Blast, the regroup sends fighters more than six
    // tiles out back home, earlier in the same decision; within ten tiles
    // such an idle Sentinel would otherwise also be the nearest gatherer.
    const state = match("verdant-divide", "hard");
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    state.explored[1]!.fill(1);
    state.tick = 1010;
    const hq = headquarters(state, 1)!,
      blue = headquarters(state, 0)!;
    state.baseBlasts = [
      {
        owner: 0,
        headquartersId: blue.id,
        startTick: state.tick - BASE_BLAST_CHARGE_TICKS,
      },
    ];
    const spot = camouflageSpot(observe(state, 1), 1, hq)!;
    const target = tileCenter(spot.tileX, spot.tileY);
    // Eight tiles out, on the side away from the forest.
    const away = distance(target, hq) || 1;
    const out = tileOf({
      x: hq.x - ((target.x - hq.x) / away) * 8 * TILE,
      y: hq.y - ((target.y - hq.y) / away) * 8 * TILE,
    });
    const lone = spawnEntity(
      state,
      "soldier",
      1,
      tileCenter(out.tileX, out.tileY),
    );
    lone.order = { type: "idle" };
    // Enough fighters, all busy attacking far away.
    for (let i = 0; i < MIN_FIGHTERS_FOR_CAMOUFLAGE; i++)
      spawnEntity(state, "soldier", 1, {
        x: blue.x,
        y: blue.y + 3000 + i * 400,
      }).order = {
        type: "attack-move",
        destination: { x: blue.x, y: blue.y },
      } as Entity["order"];
    // Without the regroup's order it would be the gatherer.
    const seen = observe(state, 1);
    const fighters = seen.entities.filter(
      (e) => e.owner === 1 && e.kind === "soldier",
    );
    expect(
      planCamouflageGathering(seen, 1, hq, fighters, new Set(), false),
    ).toMatchObject([{ type: "move", entityIds: [lone.id] }]);
    expect(regroupAfterBlast(seen, 1)).toMatchObject([
      { type: "move", entityIds: [lone.id] },
    ]);
    const commands = new SkirmishOpponent().commands(state, 1);
    const forLone = commands.filter(
      (c) => "entityIds" in c && c.entityIds.includes(lone.id),
    );
    expect(forLone).toHaveLength(1);
    expect(forLone[0]).toMatchObject({ type: "move" });
    expect(
      distance((forLone[0] as { destination: Point }).destination, target),
    ).toBeGreaterThan(TILE);
  });

  it("never gathers on Copper Spring, which has no forest", () => {
    const played = play(match("copper-spring", "hard"), 1, 3000);
    expect(played.peak).toBe(0);
    expect(played.commands.some((c) => c.type === "camouflage")).toBe(false);
  }, 30_000);

  it("replays to the same state and continues identically from a snapshot", () => {
    const run = () => {
      const state = match("verdant-divide", "hard");
      play(state, 1, 2600);
      return state;
    };
    const first = run();
    expect(hashState(first)).toBe(hashState(run()));
    const resumed = restore(serialize(first));
    const original = first;
    play(original, 1, 300);
    play(resumed, 1, 300);
    expect(hashState(resumed)).toBe(hashState(original));
  }, 30_000);
});
