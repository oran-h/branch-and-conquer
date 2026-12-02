import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import { createGame, headquarters, spawnEntity, step } from "@bac/simulation";
import type { EntityKind, GameState, ResourceDeposit } from "@bac/shared";
import { ownEverything } from "./territory-helpers";

// Is the Crystal Extractor (#350) a worthwhile defended investment rather
// than an automatic opening purchase? Its income per minute against an
// ordinary and a Heavy Harvester's, on the field nearest the base and on a
// far rich field, over three minutes of play.

const MINUTES = 3;
const TICKS = 20 * 60 * MINUTES;

function field(state: GameState, which: "near" | "far"): ResourceDeposit {
  const hq = headquarters(state, 0)!;
  const fields = state.map.deposits
    .filter((d) => !d.salvage)
    .sort(
      (a, b) =>
        Math.hypot(a.x - hq.x, a.y - hq.y) - Math.hypot(b.x - hq.x, b.y - hq.y),
    );
  const chosen =
    which === "near" ? fields[0]! : fields[Math.floor(fields.length / 2)]!;
  chosen.amount = 100_000;
  return chosen;
}

function setup() {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[0]!.fill(1);
  return state;
}

/** Credits per minute a Harvester of `kind` earns from that field. */
function harvesterIncome(kind: EntityKind, which: "near" | "far"): number {
  const state = setup();
  const hq = headquarters(state, 0)!;
  const target = field(state, which);
  const harvester = spawnEntity(state, kind, 0, { x: hq.x + 2500, y: hq.y });
  harvester.order = { type: "harvest", depositId: target.id };
  for (let i = 0; i < TICKS; i++) step(state);
  return state.players[0].gathered / MINUTES;
}

/** Credits per minute a finished extractor earns from that field. */
function extractorIncome(which: "near" | "far"): number {
  const state = setup();
  ownEverything(state, 0);
  const target = field(state, which);
  const extractor = spawnEntity(state, "crystal-extractor", 0, {
    x: target.x + 1000,
    y: target.y,
  });
  extractor.extractsDepositId = target.id;
  for (let i = 0; i < TICKS; i++) step(state);
  return state.players[0].gathered / MINUTES;
}

const perCredit = (income: number, kind: EntityKind) =>
  income / DEFINITIONS[kind].cost;

describe("the Crystal Extractor's payback (#350)", () => {
  it("is not worth it beside the base: a Harvester earns more there for each credit spent", () => {
    const harvester = harvesterIncome("harvester", "near");
    const extractor = extractorIncome("near");
    expect(perCredit(harvester, "harvester")).toBeGreaterThan(
      perCredit(extractor, "crystal-extractor"),
    );
  });

  it("pays on a far field, out-earning both Harvesters there for each credit", () => {
    const extractor = extractorIncome("far");
    for (const kind of ["harvester", "heavy-harvester"] as const)
      expect(perCredit(extractor, "crystal-extractor")).toBeGreaterThan(
        perCredit(harvesterIncome(kind, "far"), kind),
      );
    // It repays its price within the first few minutes of mining.
    const minutes = DEFINITIONS["crystal-extractor"].cost / extractor;
    expect(minutes).toBeLessThanOrEqual(3);
  });
});
