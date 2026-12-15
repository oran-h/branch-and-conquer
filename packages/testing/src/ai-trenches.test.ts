import { describe, expect, it } from "vitest";
import { TERRAIN_FOREST, TRENCH_COST, tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  hashState,
  isEntrenched,
  walkable,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";
import {
  DIFFICULTY_PROFILES,
  MAX_AI_TRENCHES,
  SkirmishOpponent,
  TRENCH_RING_TILES,
  camouflageGathererIds,
  planTrenches,
  trenchSites,
} from "@bac/computer-ai";
import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { exploreAll } from "./explore";

// Defensive trenches for the Hard opponent (#598): a home Sentinel digs a trench
// in a band around its own headquarters on the enemy's approach, for cover. The
// planner is Hard-only, deterministic, and never queues an invalid dig.

const HARD = DIFFICULTY_PROFILES.hard;
const NORMAL = DIFFICULTY_PROFILES.normal;
const RED: PlayerId = 1;

/** A match with only the two headquarters, everything explored, full wallets. */
function field(seed = 1): GameState {
  const state = createGame(seed, "verdant-divide", "skirmish", "hard");
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  state.players[0].credits = 5000;
  state.players[1].credits = 5000;
  return state;
}

/** Spawns `n` idle Sentinels on distinct tiles a few steps off red's HQ, far
 *  from blue so none is in combat, and returns them. */
function homeSquad(state: GameState, n: number): Entity[] {
  const hq = headquarters(state, RED)!;
  const { tileX, tileY } = {
    tileX: Math.round(hq.x / 1000),
    tileY: Math.round(hq.y / 1000),
  };
  const squad: Entity[] = [];
  let placed = 0;
  for (let r = 2; r <= 6 && placed < n; r++)
    for (let dx = -r; dx <= r && placed < n; dx++) {
      const tx = tileX + dx;
      const ty = tileY + r; // a row below the HQ, inside the home area
      if (tx < 0 || ty < 0 || tx >= state.map.width || ty >= state.map.height)
        continue;
      const here = tileCenter(tx, ty);
      if (state.entities.some((e) => e.x === here.x && e.y === here.y))
        continue;
      squad.push(spawnEntity(state, "soldier", RED, here));
      placed++;
    }
  return squad;
}

/** Spawns `n` idle Sentinels two tiles off red's HQ — inside its exit ring, so
 *  they are near home and idle but cannot dig there. */
function closeSquad(state: GameState, n: number): Entity[] {
  const hq = headquarters(state, RED)!;
  const tileX = Math.round(hq.x / 1000);
  const tileY = Math.round(hq.y / 1000);
  const squad: Entity[] = [];
  for (let dx = -2; dx <= 2 && squad.length < n; dx++)
    for (let dy = -2; dy <= 2 && squad.length < n; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== 2) continue; // the ring edge
      const tx = tileX + dx;
      const ty = tileY + dy;
      if (tx < 0 || ty < 0 || tx >= state.map.width || ty >= state.map.height)
        continue;
      const here = tileCenter(tx, ty);
      if (state.entities.some((e) => e.x === here.x && e.y === here.y))
        continue;
      squad.push(spawnEntity(state, "soldier", RED, here));
    }
  return squad;
}

function redFighters(state: GameState): Entity[] {
  return state.entities.filter((e) => e.owner === RED && e.kind === "soldier");
}

const redTrenches = (s: GameState) => s.trenches.filter((t) => t.owner === RED);

describe("Hard defensive-trench planner (planTrenches)", () => {
  it("digs a trench when an idle Sentinel stands on a valid defensive site", () => {
    const state = field();
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const sites = trenchSites(state, RED, hq, enemy);
    expect(sites.length).toBeGreaterThan(0);

    const site = sites[0]!;
    // The ring is a band around the home HQ, not far out like a mine ring.
    const ring =
      Math.hypot(
        tileCenter(site.tileX, site.tileY).x - hq.x,
        tileCenter(site.tileX, site.tileY).y - hq.y,
      ) / 1000;
    expect(ring).toBeGreaterThanOrEqual(TRENCH_RING_TILES.min);
    expect(ring).toBeLessThanOrEqual(TRENCH_RING_TILES.max);

    const digger = spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(site.tileX, site.tileY),
    );
    homeSquad(state, 5); // reach the fighter threshold

    const plan = planTrenches(
      state,
      RED,
      hq,
      enemy,
      redFighters(state),
      new Set<number>(),
      HARD,
      state.players[RED].credits,
      false,
    );
    expect(plan.commands).toHaveLength(1);
    expect(plan.commands[0]).toMatchObject({
      type: "dig-trench",
      sentinelId: digger.id,
      tileX: site.tileX,
      tileY: site.tileY,
    });
    expect(plan.creditsLeft).toBe(state.players[RED].credits - TRENCH_COST);
    // The emitted command is one the engine accepts.
    expect(validateCommand(state, plan.commands[0]).ok).toBe(true);
  });

  it("sends an idle home Sentinel to the site when none is in range yet", () => {
    const state = field();
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const sites = trenchSites(state, RED, hq, enemy);
    const target = tileCenter(sites[0]!.tileX, sites[0]!.tileY);
    // Squad sits by the HQ, inside the exit ring where it cannot dig, so the
    // plan must walk one out to the site instead of digging in place.
    closeSquad(state, 6);

    const plan = planTrenches(
      state,
      RED,
      hq,
      enemy,
      redFighters(state),
      new Set<number>(),
      HARD,
      state.players[RED].credits,
      false,
    );
    expect(plan.commands).toHaveLength(1);
    const first = plan.commands[0]!;
    expect(first.type).toBe("move");
    const move = first as Extract<
      GameCommand,
      { type: "move" | "attack-move" }
    >;
    expect(
      Math.hypot(move.destination.x - target.x, move.destination.y - target.y),
    ).toBeLessThan(1);
    expect(plan.creditsLeft).toBe(state.players[RED].credits); // nothing spent yet
  });

  it("never exceeds maxTrenches", () => {
    const state = field();
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const sites = trenchSites(state, RED, hq, enemy);
    // Already at the cap (placed trenches count toward the limit).
    const hqTileX = Math.round(hq.x / 1000);
    const hqTileY = Math.round(hq.y / 1000);
    for (let i = 0; i < MAX_AI_TRENCHES; i++)
      state.trenches.push({
        owner: RED,
        tileX: hqTileX + 8 + i,
        tileY: hqTileY,
      });
    // An idle digger stands right on a valid site, yet the cap blocks it.
    spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(sites[0]!.tileX, sites[0]!.tileY),
    );
    homeSquad(state, 6);

    const plan = planTrenches(
      state,
      RED,
      hq,
      enemy,
      redFighters(state),
      new Set<number>(),
      HARD,
      state.players[RED].credits,
      false,
    );
    expect(plan.commands).toHaveLength(0);
  });

  it("digs nothing while the base is under threat", () => {
    const state = field();
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const sites = trenchSites(state, RED, hq, enemy);
    spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(sites[0]!.tileX, sites[0]!.tileY),
    );
    homeSquad(state, 6);

    const plan = planTrenches(
      state,
      RED,
      hq,
      enemy,
      redFighters(state),
      new Set<number>(),
      HARD,
      state.players[RED].credits,
      /* underThreat */ true,
    );
    expect(plan.commands).toHaveLength(0);
  });

  it("waits for the fighter threshold before spending a digger", () => {
    const state = field();
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const sites = trenchSites(state, RED, hq, enemy);
    spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(sites[0]!.tileX, sites[0]!.tileY),
    );
    // Only three fighters total — below Hard's minFightersForTrenches.
    homeSquad(state, 2);
    expect(redFighters(state).length).toBeLessThan(HARD.minFightersForTrenches);

    const plan = planTrenches(
      state,
      RED,
      hq,
      enemy,
      redFighters(state),
      new Set<number>(),
      HARD,
      state.players[RED].credits,
      false,
    );
    expect(plan.commands).toHaveLength(0);
  });

  it("is disabled for the Normal opponent", () => {
    const state = field();
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const sites = trenchSites(state, RED, hq, enemy);
    spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(sites[0]!.tileX, sites[0]!.tileY),
    );
    homeSquad(state, 6);

    const plan = planTrenches(
      state,
      RED,
      hq,
      enemy,
      redFighters(state),
      new Set<number>(),
      NORMAL,
      state.players[RED].credits,
      false,
    );
    expect(plan.commands).toHaveLength(0);
    expect(NORMAL.maxTrenches).toBe(0);
  });

  it("plans identically across serialize/restore (replay-safe)", () => {
    const state = field();
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const sites = trenchSites(state, RED, hq, enemy);
    spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(sites[0]!.tileX, sites[0]!.tileY),
    );
    homeSquad(state, 6);

    const args = (s: GameState) =>
      [
        s,
        RED,
        headquarters(s, RED)!,
        headquarters(s, 0)!,
        redFighters(s),
        new Set<number>(),
        HARD,
        s.players[RED].credits,
        false,
      ] as const;
    const plan = planTrenches(...args(state));

    const twin = restore(serialize(state));
    expect(hashState(twin)).toBe(hashState(state));
    const twinPlan = planTrenches(...args(twin));
    expect(twinPlan.commands).toEqual(plan.commands);
    expect(twinPlan.creditsLeft).toBe(plan.creditsLeft);
  });

  it("gives a defender real cover on the trench the AI digs (the stated benefit)", () => {
    const state = field();
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const site = trenchSites(state, RED, hq, enemy)[0]!;
    const digger = spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(site.tileX, site.tileY),
    );
    const squad = homeSquad(state, 5); // reach the threshold; squad[0] is a control

    // Plan the dig, then actually apply it through the engine.
    const dig = planTrenches(
      state,
      RED,
      hq,
      enemy,
      redFighters(state),
      new Set<number>(),
      HARD,
      state.players[RED].credits,
      false,
    ).commands[0]!;
    expect(dig.type).toBe("dig-trench");
    expect(submitCommand(state, dig)).toEqual({ ok: true });
    step(state);
    expect(
      state.trenches.some(
        (t) =>
          t.owner === RED && t.tileX === site.tileX && t.tileY === site.tileY,
      ),
    ).toBe(true);

    // The Sentinel standing on it is entrenched; a squad-mate off the trench is not.
    const defender = state.entities.find((e) => e.id === digger.id)!;
    const control = state.entities.find((e) => e.id === squad[0]!.id)!;
    expect(isEntrenched(state, defender)).toBe(true);
    expect(isEntrenched(state, control)).toBe(false);

    // The same enemy shot deals less to the entrenched defender than to the
    // control, so the cover is real and not just a legal dig.
    const attacker = spawnEntity(
      state,
      "tank",
      0,
      tileCenter(site.tileX + 4, site.tileY),
    );
    expect(shotDamage(state, attacker, defender)).toBeLessThan(
      shotDamage(state, attacker, control),
    );
  });

  it("a Sentinel that digs from beside the site ends up standing in the trench, not an empty one", () => {
    // DavidSerfatyCS (#618): digging is legal from an adjacent tile, but digTrench
    // does not move the digger, so a dig from beside the site would leave the
    // trench empty and the defender without cover. The planner must walk the
    // Sentinel onto the site and dig only there, then keep it on the trench.
    const state = field();
    const enemy = headquarters(state, 0)!;
    const site = trenchSites(state, RED, headquarters(state, RED)!, enemy)[0]!;
    // Start the digger on a walkable tile BESIDE the site, never on it.
    const neighbours = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;
    const spot = neighbours
      .map(([dx, dy]) => ({ tileX: site.tileX + dx, tileY: site.tileY + dy }))
      .find((t) => walkable(state, t.tileX, t.tileY))!;
    const digger = spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(spot.tileX, spot.tileY),
    );
    homeSquad(state, 5); // reach the fighter threshold

    const drive = () => {
      for (const command of planTrenches(
        state,
        RED,
        headquarters(state, RED)!,
        enemy,
        redFighters(state),
        new Set<number>(),
        HARD,
        state.players[RED].credits,
        false,
      ).commands)
        expect(submitCommand(state, command)).toEqual({ ok: true });
      step(state);
    };

    // Run the planner until a red trench exists.
    let ticks = 0;
    while (ticks < 300 && !state.trenches.some((t) => t.owner === RED)) {
      drive();
      ticks++;
    }
    expect(state.trenches.some((t) => t.owner === RED)).toBe(true);
    // The digger now actually stands in the trench it dug — real cover.
    const after = () => state.entities.find((e) => e.id === digger.id)!;
    expect(isEntrenched(state, after())).toBe(true);
    // And it is not pulled off to dig elsewhere: it holds the trench.
    for (let t = 0; t < 40; t++) drive();
    expect(isEntrenched(state, after())).toBe(true);
  });
});

describe("Hard opponent digs trenches through the full command path", () => {
  // Plays red with the real opponent against an idle blue, submitting every
  // command and asserting it is accepted (so an invalid dig would fail here).
  function play(state: GameState, ticks: number): GameCommand[] {
    const opponent = new SkirmishOpponent();
    const accepted: GameCommand[] = [];
    for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
      for (const command of opponent.commands(state, 1)) {
        expect(submitCommand(state, command)).toEqual({ ok: true });
        accepted.push(command);
      }
      step(state);
    }
    return accepted;
  }

  it("eventually digs a defensive trench, and every command it issues is legal", () => {
    const state = field(2026);
    homeSquad(state, 8); // a home defence force, idle and out of combat
    const commands = play(state, 900);
    expect(redTrenches(state).length).toBeGreaterThan(0);
    // Every trench it dug sits in the defensive band around its own HQ.
    const hq = headquarters(state, RED)!;
    for (const t of redTrenches(state)) {
      const ring =
        Math.hypot(
          tileCenter(t.tileX, t.tileY).x - hq.x,
          tileCenter(t.tileX, t.tileY).y - hq.y,
        ) / 1000;
      expect(ring).toBeLessThanOrEqual(TRENCH_RING_TILES.max + 0.5);
    }
    expect(commands.some((c) => c.type === "dig-trench")).toBe(true);
  }, 30_000);

  it("leaves a Sentinel gathering camouflage beside a forest alone when another idle Sentinel can dig", () => {
    const state = field(2026);
    const hq = headquarters(state, RED)!;
    const enemy = headquarters(state, 0)!;
    const site = trenchSites(state, RED, hq, enemy)[0]!;
    // Park a camouflage gatherer directly on the site beside a forest tile, and
    // a second idle Sentinel farther away; reserving camouflage gatherers must
    // leave the gatherer alone and pick the other Sentinel.
    state.map.terrain[(site.tileY - 1) * state.map.width + site.tileX] =
      TERRAIN_FOREST;
    const gatherer = spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(site.tileX, site.tileY),
    );
    const backup = spawnEntity(
      state,
      "soldier",
      RED,
      tileCenter(site.tileX + 1, site.tileY + 1),
    );
    homeSquad(state, 6);
    state.players[RED].camouflage = 0;

    const fighters = redFighters(state);
    const busy = new Set(camouflageGathererIds(state, RED, hq, fighters));
    expect(busy.has(gatherer.id)).toBe(true);
    expect(busy.has(backup.id)).toBe(false);

    const plan = planTrenches(
      state,
      RED,
      hq,
      enemy,
      fighters,
      busy,
      HARD,
      state.players[RED].credits,
      false,
    );
    expect(plan.commands).toHaveLength(1);
    const cmd = plan.commands[0]!;
    expect(cmd.type).toBe("move");
    if (cmd.type === "move") {
      expect(cmd.entityIds).not.toContain(gatherer.id);
      expect(cmd.entityIds).toContain(backup.id);
    }
  });
});
