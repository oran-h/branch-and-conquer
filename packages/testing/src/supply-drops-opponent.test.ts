import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import { SUPPLY_DROP, tileCenter } from "@bac/content";
import {
  TILE,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  createGame,
  distance,
  hashState,
  headquarters,
  isExplored,
  observe,
  restore,
  revealVision,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  supplyDropSite,
} from "@bac/simulation";
import { advance } from "./index";

const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/**
 * Both headquarters and the starting Sentinels of `owner` only. Nobody has
 * credits, so the opponent issues no production and no Harvester orders,
 * and with three fighters it never launches a wave (it needs four).
 */
function field(owner: PlayerId, seed?: number): GameState {
  const state = createGame(seed);
  state.entities = state.entities.filter(
    (e) =>
      e.kind === "headquarters" || (e.owner === owner && e.kind === "soldier"),
  );
  state.players[0].credits = 0;
  state.players[1].credits = 0;
  return state;
}

/**
 * Landing tick of drop `k` (0 is the first, on the centre tile for even
 * seeds and on its mirror for odd seeds).
 */
const landTickOf = (k: number) =>
  SUPPLY_DROP.firstLandTick + k * SUPPLY_DROP.intervalTicks;

/**
 * The opponent decides on ticks that are multiples of 20. This one, shortly
 * after the first landing, is neither an announcement nor a wave tick
 * (checked in the control test).
 */
const DECISION = SUPPLY_DROP.firstLandTick + 20;

/**
 * Sets drop `k` on its scheduled site: landed 20 ticks ago, or announced
 * with 200 ticks to go (both decision ticks, neither a wave tick). Returns
 * the site centre.
 */
function drop(
  state: GameState,
  phase: "announced" | "landed",
  k = 0,
  tick = phase === "landed" ? landTickOf(k) + 20 : landTickOf(k) - 200,
) {
  const site = supplyDropSite(state.seed, k);
  state.tick = tick;
  state.supplyDrop = {
    tileX: site.tileX,
    tileY: site.tileY,
    landTick: landTickOf(k),
    holder: null,
    progress: 0,
  };
  return tileCenter(site.tileX, site.tileY);
}

/** An attack-move whose destination is within one tile of the site. */
function toSite(command: GameCommand, site: Point): boolean {
  return (
    command.type === "attack-move" &&
    Math.abs(command.destination.x - site.x) <= TILE &&
    Math.abs(command.destination.y - site.y) <= TILE
  );
}

function sentIds(commands: GameCommand[], site: Point): number[] {
  return [
    ...new Set(
      commands
        .filter((c) => toSite(c, site))
        .flatMap((c) => ("entityIds" in c ? c.entityIds : [])),
    ),
  ];
}

describe("computer opponent and supply drops", () => {
  it.each([0, 1] as const)(
    "player %i sends its idle Sentinels to an announced or landed crate with attack-move",
    (owner) => {
      // The centre crate (on (36,23) for the even seed 2026, on (35,24) for
      // the odd seed 7), then both crates of the first mirrored pair.
      expect(supplyDropSite(2026, 0)).toEqual({ tileX: 36, tileY: 23 });
      expect(supplyDropSite(7, 0)).toEqual({ tileX: 35, tileY: 24 });
      for (const seed of [2026, 7])
        for (const k of [0, 1, 2])
          for (const phase of ["announced", "landed"] as const) {
            const state = field(owner, seed);
            const site = drop(state, phase, k);
            const commands = new SkirmishOpponent().commands(state, owner);
            const sent = sentIds(commands, site);
            const own = state.entities
              .filter((e) => e.owner === owner && e.kind === "soldier")
              .map((e) => e.id);
            expect(sent.length).toBeGreaterThan(0);
            for (const id of sent) expect(own).toContain(id);
            expect(commands.some((c) => c.type === "move")).toBe(false);
            for (const command of commands)
              expect(submitCommand(state, command)).toEqual({ ok: true });
          }
    },
  );

  it("does nothing new without a drop (control)", () => {
    const announce = SUPPLY_DROP.firstLandTick - SUPPLY_DROP.noticeTicks;
    expect(DECISION % 20).toBe(0);
    expect(DECISION >= announce).toBe(true);
    expect((DECISION - announce) % SUPPLY_DROP.intervalTicks).not.toBe(0);
    expect(DECISION >= 1800 && DECISION % 600 === 0).toBe(false);
    const state = field(1);
    state.tick = DECISION;
    expect(state.supplyDrop).toBeNull();
    const commands = new SkirmishOpponent().commands(state, 1);
    // Nothing goes to any site a crate of this match could land on.
    for (let k = 0; k < 3; k++) {
      const { tileX, tileY } = supplyDropSite(state.seed, k);
      expect(sentIds(commands, tileCenter(tileX, tileY))).toEqual([]);
    }
    // Fog of war (#103): the only attack-move left is the scouting order of
    // the longest-serving Sentinel, to a tile it has not explored.
    const scout = state.entities.find(
      (e) => e.owner === 1 && e.kind === "soldier",
    )!;
    for (const command of commands) {
      if (command.type !== "attack-move") continue;
      expect(command.entityIds).toEqual([scout.id]);
      expect(
        isExplored(
          state,
          1,
          Math.floor(command.destination.x / TILE),
          Math.floor(command.destination.y / TILE),
        ),
      ).toBe(false);
    }
    // The same decision with a landed crate adds only orders to the crate.
    const withDrop = field(1);
    const site = drop(withDrop, "landed");
    expect(withDrop.tick).toBe(DECISION);
    const supplied = new SkirmishOpponent().commands(withDrop, 1);
    expect(sentIds(supplied, site).length).toBeGreaterThan(0);
    expect(supplied.filter((c) => !toSite(c, site))).toEqual(commands);
  });

  it("commits at most three fighters and counts those already committed", () => {
    const state = field(1);
    const site = drop(state, "landed");
    for (let i = 0; i < 2; i++)
      spawnEntity(state, "soldier", 1, tileCenter(31, 16 + i));
    const fighters = state.entities.filter(
      (e) => e.owner === 1 && e.kind === "soldier",
    );
    expect(fighters).toHaveLength(5);
    expect(
      sentIds(new SkirmishOpponent().commands(state, 1), site),
    ).toHaveLength(3);

    // Three already on their way: nothing more is sent.
    for (const unit of fighters.slice(0, 3))
      unit.order = { type: "attack-move", destination: { ...site } };
    expect(sentIds(new SkirmishOpponent().commands(state, 1), site)).toEqual(
      [],
    );

    // Three already standing on the site count as committed too.
    for (const unit of fighters) unit.order = { type: "idle" };
    fighters.slice(0, 3).forEach((unit, i) => {
      unit.x = site.x + (i - 1) * 400;
      unit.y = site.y;
    });
    // Units that walked there would have explored around the site; without
    // this the scout (#103) would head for an unexplored tile next to it.
    revealVision(state);
    expect(sentIds(new SkirmishOpponent().commands(state, 1), site)).toEqual(
      [],
    );
  });

  it.each([0, 1] as const)(
    "player %i sends no squad while an enemy is near its headquarters",
    (owner) => {
      const state = field(owner);
      const site = drop(state, "landed");
      const hq = headquarters(state, owner)!;
      // Draw the fighters three tiles off the rally point so the base
      // defense has guards to call back and gives a real order to compare.
      const fighters = state.entities.filter(
        (e) => e.owner === owner && e.kind === "soldier",
      );
      for (const unit of fighters) {
        unit.x = hq.rally.x + (owner === 0 ? 3000 : -3000);
        unit.y = hq.rally.y;
      }
      // Control: the same position without the intruder sends a squad of
      // three, so the intruder alone is what holds it back below.
      const quiet = structuredClone(state);
      expect(
        sentIds(new SkirmishOpponent().commands(quiet, owner), site),
      ).toHaveLength(3);
      const intruder = spawnEntity(state, "soldier", other(owner), {
        x: hq.x + (owner === 0 ? 3000 : -3000),
        y: hq.y + 2000,
      });
      // Within the opponent's 6.5-tile headquarters defense radius.
      expect(distance(intruder, hq)).toBeLessThanOrEqual(6.5 * TILE);
      const calm = structuredClone(state);
      calm.supplyDrop = null;
      const commands = new SkirmishOpponent().commands(state, owner);
      expect(sentIds(commands, site)).toEqual([]);
      // The base defense runs: it calls two guards back to the rally point.
      const recall = commands.find((c) => c.type === "move");
      expect(recall).toMatchObject({ destination: hq.rally });
      expect(recall && "entityIds" in recall && recall.entityIds).toHaveLength(
        2,
      );
      // While the base is threatened the crate changes nothing: the orders
      // are exactly those of the same position without a crate.
      expect(commands).toEqual(new SkirmishOpponent().commands(calm, owner));
    },
  );

  it.each([0, 1] as const)(
    "player %i collects an uncontested crate through normal orders",
    (owner) => {
      const state = field(owner);
      const site = drop(state, "landed", 0, SUPPLY_DROP.firstLandTick);
      const ai = new SkirmishOpponent();
      const issued: GameCommand[] = [];
      const jumps: number[] = [];
      const end = SUPPLY_DROP.firstLandTick + SUPPLY_DROP.lifetimeTicks;
      while (state.supplyDrop && state.tick < end) {
        for (const command of ai.commands(state, owner)) {
          issued.push(command);
          expect(submitCommand(state, command)).toEqual({ ok: true });
        }
        const before = state.players[owner].credits;
        step(state);
        if (state.players[owner].credits !== before)
          jumps.push(state.players[owner].credits - before);
      }
      expect(state.supplyDrop).toBeNull();
      expect(state.tick).toBeLessThan(end);
      expect(jumps).toEqual([SUPPLY_DROP.reward]);
      expect(state.players[other(owner)].credits).toBe(0);
      expect(issued.some((c) => c.type === "move")).toBe(false);
      expect(sentIds(issued, site).length).toBeGreaterThan(0);
      expect(
        state.entities.some(
          (e) =>
            e.owner === owner &&
            e.kind === "soldier" &&
            distance(e, site) <= SUPPLY_DROP.radius,
        ),
      ).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "player %i decides on a crate from its own observation only",
    (owner) => {
      for (const phase of ["announced", "landed"] as const) {
        const visible = field(owner, 7);
        const site = drop(visible, phase);
        const crate = visible.supplyDrop!;
        expect(isExplored(visible, owner, crate.tileX, crate.tileY)).toBe(
          false,
        );
        // The same match with hidden enemy units holding the crate.
        const hidden = restore(serialize(visible));
        for (const dx of [-400, 0, 400]) {
          const unit = spawnEntity(hidden, "soldier", other(owner), {
            x: site.x + dx,
            y: site.y,
          });
          unit.nextAttack = Number.MAX_SAFE_INTEGER;
        }
        if (phase === "landed")
          hidden.supplyDrop = { ...crate, holder: other(owner), progress: 20 };
        expect(observe(hidden, owner).supplyDrop).toEqual(crate);

        const ai = new SkirmishOpponent();
        const commands = ai.commands(visible, owner);
        expect(sentIds(commands, site).length).toBeGreaterThan(0);
        expect(ai.commands(hidden, owner)).toEqual(commands);
        // Its own observation is all it needs: the same orders result.
        expect(ai.commands(observe(hidden, owner), owner)).toEqual(commands);
      }
    },
  );

  it("a restored snapshot yields the same commands and the same continuation", () => {
    const state = field(1);
    drop(state, "landed", 0, SUPPLY_DROP.firstLandTick);
    advance(state, 20, [1]);
    expect(state.tick % 20).toBe(0);
    const restored = restore(serialize(state));
    const commands = new SkirmishOpponent().commands(state, 1);
    expect(new SkirmishOpponent().commands(restored, 1)).toEqual(commands);
    advance(state, 300, [1]);
    advance(restored, 300, [1]);
    expect(hashState(restored)).toBe(hashState(state));

    // The same holds at the moment the squad is chosen.
    const fresh = field(1);
    const site = drop(fresh, "landed");
    const again = restore(serialize(fresh));
    const first = new SkirmishOpponent().commands(fresh, 1);
    expect(sentIds(first, site).length).toBeGreaterThan(0);
    expect(new SkirmishOpponent().commands(again, 1)).toEqual(first);

    // And for an announced crate of a mirrored pair on another seed.
    for (const k of [1, 2]) {
      const paired = field(0, 4242);
      const target = drop(paired, "announced", k);
      const copy = restore(serialize(paired));
      const orders = new SkirmishOpponent().commands(paired, 0);
      expect(sentIds(orders, target).length).toBeGreaterThan(0);
      expect(new SkirmishOpponent().commands(copy, 0)).toEqual(orders);
    }
  });
});
