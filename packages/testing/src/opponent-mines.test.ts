import { describe, expect, it } from "vitest";
import {
  BATTLEFIELDS,
  NAVAL_BATTLEFIELD,
  DEFINITIONS,
  MINE_COST,
  tileCenter,
} from "@bac/content";
import {
  canObserve,
  createGame,
  distance,
  hashState,
  headquarters,
  inBuildArea,
  inVantageBuildRadius,
  isExplored,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "@bac/simulation";
import {
  TILE,
  type BattlefieldId,
  type Entity,
  type GameCommand,
  type GameState,
} from "@bac/shared";
import {
  DIFFICULTY_PROFILES,
  MAX_AI_MINES,
  MINE_RING_TILES,
  MINE_SPACING_TILES,
  SkirmishOpponent,
  mineSites,
  planMines,
} from "@bac/computer-ai";

const HARD = DIFFICULTY_PROFILES.hard;
const FIELDS = Object.keys(BATTLEFIELDS).filter(
  (id) => id !== NAVAL_BATTLEFIELD,
) as BattlefieldId[];

/**
 * Plays red with the opponent against an idle blue, submitting every command
 * and checking it is accepted. Returns the accepted commands.
 */
function play(
  state: GameState,
  ticks: number,
  opponent = new SkirmishOpponent(),
): GameCommand[] {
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

const redMines = (state: GameState) => state.mines.filter((m) => m.owner === 1);

/**
 * Red with an empty base apart from its headquarters, `sentinels` idle
 * Sentinels two tiles in front of it, and plenty of credits: the mine plan's
 * gates can then be set one at a time.
 */
function home(sentinels = HARD.minFightersForMines) {
  const state = createGame(2026, "verdant-divide", "skirmish", "hard");
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.players[1].credits = 1000;
  const hq = headquarters(state, 1)!;
  const { tileX, tileY } = tileOf(hq);
  for (let i = 0; i < sentinels; i++) {
    const unit = spawnEntity(
      state,
      "soldier",
      1,
      tileCenter(tileX - 2, tileY + 2 + (i % 3)),
    );
    unit.order = { type: "idle" };
  }
  const enemy = headquarters(state, 0)!;
  return { state, hq, enemy };
}

function plan(
  state: GameState,
  options: { credits?: number; threat?: boolean; busy?: number[] } = {},
) {
  const seen = observe(state, 1);
  const hq = headquarters(seen, 1)!;
  // Where the opponent aims: the enemy headquarters (it uses the mirrored
  // start while that is unexplored).
  const enemy = headquarters(state, 0)!;
  const fighters = seen.entities.filter(
    (e) => e.owner === 1 && DEFINITIONS[e.kind].behavior === "combat",
  );
  return planMines(
    seen,
    1,
    hq,
    enemy,
    fighters,
    new Set(options.busy ?? []),
    HARD,
    options.credits ?? state.players[1].credits,
    options.threat ?? false,
  );
}

/** The first `count` walkable tiles red has not explored, row by row. */
function unexploredTiles(state: GameState, count: number) {
  const tiles: { tileX: number; tileY: number }[] = [];
  for (let y = 0; y < state.map.height && tiles.length < count; y++)
    for (let x = 0; x < state.map.width && tiles.length < count; x++)
      if (!isExplored(state, 1, x, y) && walkable(state, x, y))
        tiles.push({ tileX: x, tileY: y });
  return tiles;
}

/** Moves a unit onto a tile centre and leaves it idle there. */
function standOn(unit: Entity, tile: { tileX: number; tileY: number }) {
  const at = tileCenter(tile.tileX, tile.tileY);
  unit.x = at.x;
  unit.y = at.y;
  unit.order = { type: "idle" };
}

describe("the Hard opponent's mines (#91)", () => {
  it("is Hard only: Normal never lays one, and Hard keeps at most two of the four allowed", () => {
    expect(DIFFICULTY_PROFILES.normal.maxMines).toBe(0);
    expect(HARD.maxMines).toBe(MAX_AI_MINES);
    expect(MAX_AI_MINES).toBe(2);

    const normal = createGame(2026, "verdant-divide", "skirmish", "normal");
    const commands = play(normal, 3000);
    expect(commands.some((c) => c.type === "place-mine")).toBe(false);
    expect(redMines(normal)).toEqual([]);
  });

  it.each(FIELDS)(
    "on %s, lays mines only through accepted commands, on legal spaced sites of the enemy's route",
    (field) => {
      const state = createGame(2026, field, "skirmish", "hard");
      const hq = headquarters(state, 1)!;
      let most = 0;
      let firstTick = -1;
      for (let t = 0; t < 3000 && state.outcome === "playing"; t += 100) {
        play(state, 100);
        most = Math.max(most, redMines(state).length);
        if (firstTick < 0 && redMines(state).length) firstTick = state.tick;
      }
      expect(firstTick).toBeGreaterThan(0);
      expect(most).toBeGreaterThanOrEqual(1);
      expect(most).toBeLessThanOrEqual(MAX_AI_MINES);
      const mines = redMines(state);
      for (const mine of mines) {
        const ring = distance(tileCenter(mine.tileX, mine.tileY), hq) / TILE;
        expect(ring).toBeGreaterThanOrEqual(MINE_RING_TILES.min);
        expect(ring).toBeLessThanOrEqual(MINE_RING_TILES.max);
        expect(inBuildArea(state, 0, mine.tileX, mine.tileY)).toBe(false);
        expect(inVantageBuildRadius(state, mine.tileX, mine.tileY)).toBe(false);
        for (const other of mines)
          if (other !== mine)
            expect(
              Math.hypot(other.tileX - mine.tileX, other.tileY - mine.tileY),
            ).toBeGreaterThanOrEqual(MINE_SPACING_TILES);
      }
    },
  );

  it("sends the closest idle Sentinel to the first site on the enemy's route", () => {
    const { state, hq, enemy } = home();
    const site = mineSites(observe(state, 1), 1, hq, enemy)[0]!;
    const target = tileCenter(site.tileX, site.tileY);
    const sentinels = state.entities.filter((e) => e.kind === "soldier");
    const closest = [...sentinels].sort(
      (a, b) => distance(a, target) - distance(b, target) || a.id - b.id,
    )[0]!;
    expect(plan(state)).toEqual({
      commands: [
        {
          playerId: 1,
          tick: state.tick,
          type: "move",
          entityIds: [closest.id],
          destination: target,
        },
      ],
      creditsLeft: 1000,
    });
    // A Sentinel already walking there is not sent twice.
    closest.order = { type: "move", destination: target };
    expect(plan(state).commands).toEqual([]);
  });

  it("lays the mine from the site, and pays only then", () => {
    const { state, hq, enemy } = home();
    const site = mineSites(observe(state, 1), 1, hq, enemy)[0]!;
    const [layer] = state.entities.filter((e) => e.kind === "soldier");
    standOn(layer!, site);
    const onSite = plan(state);
    expect(onSite).toEqual({
      commands: [
        {
          playerId: 1,
          tick: state.tick,
          type: "place-mine",
          sentinelId: layer!.id,
        },
      ],
      creditsLeft: 1000 - MINE_COST,
    });
    expect(submitCommand(state, onSite.commands[0]!).ok).toBe(true);
    step(state);
    expect(redMines(state)).toEqual([
      { owner: 1, tileX: site.tileX, tileY: site.tileY },
    ]);
    expect(state.players[1].credits).toBe(1000 - MINE_COST);
  });

  it("lays it from a neighbouring tile when another unit holds the site, if that tile is a site too", () => {
    const { state, hq, enemy } = home();
    const site = mineSites(observe(state, 1), 1, hq, enemy)[0]!;
    const ring = (x: number, y: number) =>
      distance(tileCenter(x, y), hq) / TILE;
    const neighbours: { tileX: number; tileY: number }[] = [];
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1]) {
        const x = site.tileX + dx,
          y = site.tileY + dy;
        if ((dx || dy) && walkable(state, x, y))
          neighbours.push({ tileX: x, tileY: y });
      }
    const good = neighbours.find(
      (n) =>
        ring(n.tileX, n.tileY) >= MINE_RING_TILES.min &&
        ring(n.tileX, n.tileY) <= MINE_RING_TILES.max &&
        !inVantageBuildRadius(state, n.tileX, n.tileY) &&
        !inBuildArea(state, 0, n.tileX, n.tileY),
    )!;
    const outside = neighbours.find(
      (n) =>
        ring(n.tileX, n.tileY) < MINE_RING_TILES.min ||
        ring(n.tileX, n.tileY) > MINE_RING_TILES.max,
    );
    const [layer] = state.entities.filter((e) => e.kind === "soldier");
    standOn(layer!, good);
    expect(plan(state).commands).toEqual([
      {
        playerId: 1,
        tick: state.tick,
        type: "place-mine",
        sentinelId: layer!.id,
      },
    ]);
    // Next to the site but outside the ring, it does not lay one there.
    if (outside) {
      standOn(layer!, outside);
      expect(plan(state).commands.some((c) => c.type === "place-mine")).toBe(
        false,
      );
    }
  });

  it("lays nothing while threatened, with too few fighters, at the cap, or for a busy Sentinel", () => {
    const { state, hq, enemy } = home();
    expect(plan(state).commands).toHaveLength(1);
    expect(plan(state, { threat: true }).commands).toEqual([]);

    const few = home(HARD.minFightersForMines - 1).state;
    expect(plan(few).commands).toEqual([]);

    const busy = state.entities
      .filter((e) => e.kind === "soldier")
      .map((e) => e.id);
    expect(plan(state, { busy }).commands).toEqual([]);

    // Mines elsewhere on the map still count towards the cap.
    state.mines.push(
      ...Array.from({ length: MAX_AI_MINES }, (_, i) => ({
        owner: 1 as const,
        tileX: 1 + i * 3,
        tileY: 1,
      })),
    );
    expect(mineSites(observe(state, 1), 1, hq, enemy).length).toBeGreaterThan(
      0,
    );
    expect(plan(state).commands).toEqual([]);
  });

  it("never sends or lays with a Sentinel that is fighting a seen enemy", () => {
    const { state, hq, enemy } = home();
    const site = mineSites(observe(state, 1), 1, hq, enemy)[0]!;
    const target = tileCenter(site.tileX, site.tileY);
    const range = DEFINITIONS.soldier.range;
    // Tiles on the line from the site to the headquarters, `k` tiles in.
    const home_ = tileOf(hq);
    const along = (k: number) => {
      const length = Math.hypot(
        home_.tileX - site.tileX,
        home_.tileY - site.tileY,
      );
      return {
        tileX: Math.round(
          site.tileX + ((home_.tileX - site.tileX) * k) / length,
        ),
        tileY: Math.round(
          site.tileY + ((home_.tileY - site.tileY) * k) / length,
        ),
      };
    };
    // One Sentinel stands three tiles in from the site, nearer to it than
    // the others; a blue Sentinel one tile from the site is within its range
    // and out of everyone else's.
    const sentinels = state.entities.filter((e) => e.kind === "soldier");
    const forward = sentinels[0]!;
    const post = along(3);
    expect(walkable(state, post.tileX, post.tileY)).toBe(true);
    standOn(forward, post);
    const raider = spawnEntity(
      state,
      "soldier",
      0,
      tileCenter(along(1).tileX, along(1).tileY),
    );
    raider.order = { type: "idle" };
    const fighting = (unit: Entity) => distance(raider, unit) <= range;
    expect(fighting(forward)).toBe(true);
    const others = sentinels.filter((e) => e !== forward);
    expect(others.some(fighting)).toBe(false);
    const closest = [...sentinels].sort(
      (a, b) => distance(a, target) - distance(b, target) || a.id - b.id,
    )[0];
    expect(closest).toBe(forward);

    // The fighting Sentinel is not sent; the closest one that is free is.
    const free = [...others].sort(
      (a, b) => distance(a, target) - distance(b, target) || a.id - b.id,
    )[0]!;
    expect(plan(state).commands).toEqual([
      {
        playerId: 1,
        tick: state.tick,
        type: "move",
        entityIds: [free.id],
        destination: target,
      },
    ]);

    // Standing on the site with the enemy in range, it does not lay the mine.
    standOn(forward, site);
    expect(fighting(forward)).toBe(true);
    expect(plan(state).commands.some((c) => c.type === "place-mine")).toBe(
      false,
    );
    // Once the enemy is gone, it lays it.
    state.entities = state.entities.filter((e) => e !== raider);
    expect(plan(state).commands).toEqual([
      {
        playerId: 1,
        tick: state.tick,
        type: "place-mine",
        sentinelId: forward.id,
      },
    ]);
  });

  it("spends only surplus: it keeps a Sentinel's price in hand while nothing is queued", () => {
    const { state } = home();
    const need = MINE_COST + DEFINITIONS.soldier.cost;
    expect(plan(state, { credits: need - 1 }).commands).toEqual([]);
    expect(plan(state, { credits: need }).commands).toHaveLength(1);
    const hq = headquarters(state, 1)!;
    hq.queue.push({
      id: 99,
      kind: "soldier",
      total: 100,
      remaining: 50,
      price: DEFINITIONS.soldier.cost,
    });
    expect(plan(state, { credits: MINE_COST - 1 }).commands).toEqual([]);
    expect(plan(state, { credits: MINE_COST }).commands).toHaveLength(1);
  });

  it("keeps its sites spaced from its own mines", () => {
    const { state, hq, enemy } = home();
    const first = mineSites(observe(state, 1), 1, hq, enemy)[0]!;
    state.mines.push({ owner: 1, tileX: first.tileX, tileY: first.tileY });
    for (const site of mineSites(observe(state, 1), 1, hq, enemy))
      expect(
        Math.hypot(site.tileX - first.tileX, site.tileY - first.tileY),
      ).toBeGreaterThanOrEqual(MINE_SPACING_TILES);
  });

  it("decides only from what it has seen: hidden enemy units change none of its commands", () => {
    const state = createGame(2026, "verdant-divide", "skirmish", "hard");
    play(state, 1200);
    const ai = new SkirmishOpponent();
    let compared = 0;
    // Through the time it lays its mines, add Tanks to blue's unexplored base
    // in a copy and compare the commands it gives in both.
    for (let i = 0; i < 12; i++) {
      const hidden = restore(serialize(state));
      const tanks = unexploredTiles(hidden, 3).map((tile) =>
        spawnEntity(hidden, "tank", 0, tileCenter(tile.tileX, tile.tileY)),
      );

      if (tanks.every((tank) => !canObserve(hidden, 1, tank))) {
        expect(state.tick % HARD.decisionInterval).toBe(0);
        expect(ai.commands(hidden, 1)).toEqual(ai.commands(state, 1));
        compared++;
      }
      play(state, 50);
    }
    expect(compared).toBeGreaterThan(5);
    expect(redMines(state).length).toBeGreaterThanOrEqual(1);
  });

  it("continues identically from a snapshot taken while a Sentinel walks to a site", () => {
    const state = createGame(2026, "verdant-divide", "skirmish", "hard");
    const hq = headquarters(state, 1)!;
    const enemy = headquarters(state, 0)!;
    let walking = false;
    // A Sentinel's move order lasts many ticks, so checking at each of its
    // decisions is enough to catch the walk.
    for (let i = 0; i < 200 && !walking; i++) {
      play(state, HARD.decisionInterval);
      const site = mineSites(observe(state, 1), 1, hq, enemy)[0];
      walking =
        !!site &&
        state.entities.some(
          (e) =>
            e.owner === 1 &&
            e.order.type === "move" &&
            distance(e.order.destination, tileCenter(site.tileX, site.tileY)) <
              TILE / 2,
        );
    }
    expect(walking).toBe(true);
    const restored = restore(serialize(state));
    const before = play(state, 600);
    const after = play(restored, 600);
    expect(after).toEqual(before);
    expect(hashState(restored)).toBe(hashState(state));
    expect(redMines(state).length).toBeGreaterThanOrEqual(1);
  }, 30_000);
});
