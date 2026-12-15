import { saveGame, loadSavedGame } from "../../../apps/web/src/saved-game";
import { describe, expect, it } from "vitest";
import {
  OPENING_KINDS,
  type BattlefieldId,
  type OpeningKind,
} from "@bac/shared";
import {
  BATTLEFIELDS,
  NAVAL_BATTLEFIELD,
  DEFINITIONS,
  OPENINGS,
  OPENING_BUDGET,
  openingCredits,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { walkable } from "../../simulation/src/pathfinding";
import { recordOf } from "../../../apps/web/src/records";

describe("equal-budget Skirmish openings", () => {
  for (const opening of OPENING_KINDS) {
    for (const map of Object.keys(BATTLEFIELDS).filter(
      (map) => map !== NAVAL_BATTLEFIELD,
    ) as BattlefieldId[]) {
      it(`${opening} deploys legal mirrored rosters on ${map}`, () => {
        for (const seed of [1, 2026, 428]) {
          const state = createGame(seed, map, "skirmish", "normal", opening);
          for (const owner of [0, 1] as const) {
            const units = state.entities.filter(
              (e) => e.owner === owner && e.kind !== "headquarters",
            );
            expect(units.map((e) => e.kind)).toEqual(OPENINGS[opening].units);
            expect(state.players[owner].credits).toBe(openingCredits(opening));
            expect(
              state.players[owner].credits +
                units.reduce((sum, e) => sum + DEFINITIONS[e.kind].cost, 0),
            ).toBe(OPENING_BUDGET);
            expect(state.players[owner].produced).toBe(0);
            for (const unit of units)
              expect(
                walkable(
                  state,
                  Math.floor(unit.x / 1000),
                  Math.floor(unit.y / 1000),
                  unit,
                ),
              ).toBe(true);
          }
          expect(hashState(state)).toBe(
            hashState(createGame(seed, map, "skirmish", "normal", opening)),
          );
        }
      });
    }
    it(`${opening} preserves production and continuation for both owners`, () => {
      const state = createGame(
        2026,
        "verdant-divide",
        "skirmish",
        "hard",
        opening,
      );
      for (const playerId of [0, 1] as const) {
        const hq = state.entities.find(
          (e) => e.owner === playerId && e.kind === "headquarters",
        )!;
        expect(
          submitCommand(state, {
            type: "produce",
            playerId,
            headquartersId: hq.id,
            kind: "soldier",
            tick: 0,
          }).ok,
        ).toBe(true);
      }
      for (let i = 0; i < 30; i++) step(state);
      let saved: string | null = null;
      const store = {
        getItem: () => saved,
        setItem: (_key: string, value: string) => {
          saved = value;
        },
        removeItem: () => {
          saved = null;
        },
      };
      expect(saveGame(state, store, 1)).toBe(true);
      const loaded = loadSavedGame(store);
      expect(loaded.ok).toBe(true);
      if (!loaded.ok) throw new Error(loaded.reason);
      expect(hashState(loaded.state)).toBe(hashState(state));
      const copy = restore(serialize(state));
      expect(hashState(copy)).toBe(hashState(state));
      for (let i = 0; i < 400; i++) {
        step(state);
        step(copy);
      }
      expect(hashState(copy)).toBe(hashState(state));
    });
  }

  it("retains the Standard default, credits and original placement", () => {
    const state = createGame();
    expect(state.opening).toBeUndefined();
    expect(state.players[0].credits).toBe(360);
    expect(
      state.entities
        .filter((e) => e.owner === 0)
        .map((e) => [e.kind, e.x, e.y]),
    ).toEqual([
      ["headquarters", 8500, 37500],
      ["harvester", 10500, 35500],
      ["soldier", 11500, 36500],
      ["soldier", 11500, 37500],
      ["soldier", 11500, 38500],
    ]);
    expect(hashState(restore(serialize(state)))).toBe(hashState(state));
  });

  it("keeps custom openings out of Survival and rejects unsupported input", () => {
    expect(() =>
      createGame(2026, "verdant-divide", "survival", "normal", "economy"),
    ).toThrow("Skirmish");
    expect(() =>
      createGame(
        2026,
        "verdant-divide",
        "skirmish",
        "normal",
        "invalid" as OpeningKind,
      ),
    ).toThrow("opening");
    const state = createGame(2026, "verdant-divide", "survival");
    expect(state.opening).toBeUndefined();
    expect(state.entities.filter((e) => e.owner === 0)).toHaveLength(5);
    expect(state.entities.filter((e) => e.owner === 1)).toHaveLength(1);
    for (const opening of [null, 42, "unknown", "economy"]) {
      const snapshot = { ...state, opening };
      expect(() => restore(JSON.stringify(snapshot))).toThrow("opening");
    }
  });

  it("keeps Naval's ordinary roster and rejects alternative opening metadata", () => {
    const state = createGame(2026, NAVAL_BATTLEFIELD, "naval");
    expect(state.opening).toBeUndefined();
    expect(
      state.entities
        .filter(
          (entity) => entity.owner === 0 && entity.kind !== "headquarters",
        )
        .map((entity) => entity.kind),
    ).toEqual(OPENINGS.standard.units);
    expect(hashState(restore(serialize(state)))).toBe(hashState(state));
    for (const opening of ["economy", "armored-defense"] as const) {
      expect(() =>
        createGame(2026, NAVAL_BATTLEFIELD, "naval", "normal", opening),
      ).toThrow("Skirmish");
      expect(() => restore(JSON.stringify({ ...state, opening }))).toThrow(
        "opening",
      );
    }
  });

  it("separates alternative-opening records while retaining Standard's ruleset", () => {
    const normal = createGame();
    normal.outcome = "blue";
    const standard = createGame();
    standard.opening = "standard";
    standard.outcome = "blue";
    const economy = createGame(
      2026,
      "verdant-divide",
      "skirmish",
      "normal",
      "economy",
    );
    economy.outcome = "blue";
    expect(recordOf(normal)?.ruleset).toBe(recordOf(standard)?.ruleset);
    expect(recordOf(economy)?.ruleset).toMatch(
      new RegExp(`^${recordOf(normal)?.ruleset}:opening-economy-`),
    );
    for (const opening of [null, 42, "unknown"])
      expect(() => restore(JSON.stringify({ ...normal, opening }))).toThrow(
        "opening",
      );
  });
});
