import { describe, expect, it } from "vitest";
import {
  createGame,
  createLaboratory,
  hashState,
  headquarters,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { playLaboratory } from "@bac/computer-ai";
import type { GameState } from "@bac/shared";
import { laboratoryResultText } from "../../../apps/web/src/ui/laboratory-result";
import {
  ECONOMY_GAP_RATIO,
  LOSSES_MIN,
  matchTip,
  PRODUCTION_GAP_MIN,
  UNSPENT_CREDITS_MIN,
} from "../../../apps/web/src/ui/match-tip";
import { advance } from "./index";
import { fmt, outProduced } from "./match-tip-fixtures";

type Counters = Record<"credits" | "gathered" | "produced" | "lost", number>;
const ZERO: Counters = { credits: 0, gathered: 0, produced: 0, lost: 0 };

type Outcome = GameState["outcome"];

/**
 * A fresh match whose final counters and outcome are set directly: the tip
 * reads only `players` and `outcome`, so each rule and threshold edge can be
 * staged exactly. Counters that are not given are zero; the outcome defaults
 * to a defeat.
 */
function finished(
  you: Partial<Counters>,
  red: Partial<Counters>,
  outcome: Outcome = "red",
): GameState {
  const state = createGame();
  Object.assign(state.players[0], ZERO, you);
  Object.assign(state.players[1], ZERO, red);
  state.outcome = outcome;
  return state;
}

const ruleOf = (
  you: Partial<Counters>,
  red: Partial<Counters>,
  outcome?: Outcome,
) => matchTip(finished(you, red, outcome))?.rule ?? null;

describe("match tip", () => {
  it("returns null when no rule applies", () => {
    // Nothing happened at all: 0 vs 0 is not an economy gap.
    expect(matchTip(finished({}, {}))).toBeNull();
    // An even match just below every threshold.
    expect(
      matchTip(
        finished(
          { credits: 999, gathered: 1000, produced: 10, lost: 4 },
          { gathered: 1499, produced: 19, lost: 2 },
        ),
      ),
    ).toBeNull();
  });

  it("rule 1: unspent credits only together with a production gap", () => {
    expect(
      matchTip(finished({ credits: 12345, produced: 4 }, { produced: 9 })),
    ).toEqual({
      rule: "unspent-credits",
      text: `Next match, turn banked credits into units: you ended with ${fmt(12345)} credits while Red produced 9 units to your 4.`,
    });
    const gap = [{ produced: 0 }, { produced: PRODUCTION_GAP_MIN }] as const;
    expect(ruleOf({ ...gap[0], credits: UNSPENT_CREDITS_MIN }, gap[1])).toBe(
      "unspent-credits",
    );
    expect(
      ruleOf({ ...gap[0], credits: UNSPENT_CREDITS_MIN - 1 }, gap[1]),
    ).toBe("production-gap");
    // A large balance without a production gap may be an intended reserve.
    expect(ruleOf({ credits: 50000, produced: 10 }, { produced: 10 })).toBe(
      null,
    );
    expect(ruleOf({ credits: 50000, produced: 5 }, { produced: 9 })).toBe(null);
    expect(ruleOf({ credits: 5000, gathered: 1000 }, { gathered: 1500 })).toBe(
      "economy-gap",
    );
  });

  it("rule 2: production gap needs both the ratio and the difference", () => {
    expect(matchTip(finished({ produced: 4 }, { produced: 9 }))).toEqual({
      rule: "production-gap",
      text: "Next match, keep your headquarters producing: Red produced 9 units to your 4.",
    });
    // Ratio met, difference one short.
    expect(ruleOf({ produced: 4 }, { produced: 8 })).toBeNull();
    // Difference met, ratio one short.
    expect(ruleOf({ produced: 5 }, { produced: 9 })).toBeNull();
    // Both edges exactly met.
    expect(ruleOf({ produced: 5 }, { produced: 10 })).toBe("production-gap");
    expect(ruleOf({ produced: 0 }, { produced: PRODUCTION_GAP_MIN })).toBe(
      "production-gap",
    );
    expect(
      ruleOf({ produced: 0 }, { produced: PRODUCTION_GAP_MIN - 1 }),
    ).toBeNull();
  });

  it("names a Blue that produced no units in words, not as 'to your 0'", () => {
    // Blue produced nothing: both production tips say so in words.
    expect(matchTip(finished({ credits: 1000 }, { produced: 5 }))?.text).toBe(
      `Next match, turn banked credits into units: you ended with ${fmt(1000)} credits while Red produced 5 units and you produced none.`,
    );
    expect(matchTip(finished({}, { produced: 5 }))?.text).toBe(
      "Next match, keep your headquarters producing: Red produced 5 units while you produced none.",
    );
    // From one unit on, the usual comparison returns.
    expect(
      matchTip(finished({ credits: 1000, produced: 1 }, { produced: 6 }))?.text,
    ).toBe(
      `Next match, turn banked credits into units: you ended with ${fmt(1000)} credits while Red produced 6 units to your 1.`,
    );
    expect(matchTip(finished({ produced: 1 }, { produced: 6 }))?.text).toBe(
      "Next match, keep your headquarters producing: Red produced 6 units to your 1.",
    );
    for (const produced of [0, 1])
      expect(
        matchTip(finished({ produced }, { produced: 6 }))?.text,
      ).not.toContain("to your 0");
  });

  it("rule 3: economy gap at 1.5 times Blue's income", () => {
    expect(matchTip(finished({ gathered: 2000 }, { gathered: 3000 }))).toEqual({
      rule: "economy-gap",
      text: `Next match, train extra Harvesters early: Red gathered ${fmt(3000)} credits to your ${fmt(2000)}.`,
    });
    expect(ruleOf({ gathered: 1000 }, { gathered: 1500 })).toBe("economy-gap");
    expect(ruleOf({ gathered: 1000 }, { gathered: 1499 })).toBeNull();
    // Blue gathered nothing while Red did.
    expect(ruleOf({ gathered: 0 }, { gathered: 50 })).toBe("economy-gap");
    expect(ruleOf({ gathered: 0 }, { gathered: 0 })).toBeNull();
  });

  it("rule 3 does not apply to a victory; the other rules still do", () => {
    const economy = [{ gathered: 1000 }, { gathered: 3000 }] as const;
    expect(ruleOf(...economy, "red")).toBe("economy-gap");
    expect(ruleOf(...economy, "draw")).toBe("economy-gap");
    expect(ruleOf(...economy, "blue")).toBeNull();
    // A victory with an economy gap falls through to the next rule.
    expect(
      ruleOf({ ...economy[0], lost: 6 }, { ...economy[1], lost: 3 }, "blue"),
    ).toBe("losses");
    expect(ruleOf({ credits: 1000 }, { produced: 5 }, "blue")).toBe(
      "unspent-credits",
    );
    expect(ruleOf({}, { produced: 5 }, "blue")).toBe("production-gap");
    expect(ruleOf({ lost: 5 }, {}, "blue")).toBe("losses");
  });

  it("rule 4: losses need both the ratio and the minimum", () => {
    expect(matchTip(finished({ lost: 10 }, { lost: 3 }))).toEqual({
      rule: "losses",
      text: "Next match, attack in groups and pull damaged units back: you lost 10 units and buildings to Red's 3.",
    });
    expect(ruleOf({ lost: LOSSES_MIN }, { lost: 2 })).toBe("losses");
    // Minimum met, ratio one short.
    expect(ruleOf({ lost: LOSSES_MIN }, { lost: 3 })).toBeNull();
    // Ratio met, minimum one short.
    expect(ruleOf({ lost: LOSSES_MIN - 1 }, { lost: 0 })).toBeNull();
  });

  it("applies the rules in priority order, first match wins", () => {
    const you = { credits: 1000, gathered: 1000, produced: 0, lost: 5 };
    const red = { gathered: 1500, produced: 5, lost: 0 };
    expect(ruleOf(you, red)).toBe("unspent-credits");
    expect(ruleOf({ ...you, credits: 0 }, red)).toBe("production-gap");
    expect(ruleOf(you, { ...red, produced: 0 })).toBe("economy-gap");
    expect(ruleOf(you, { ...red, produced: 0, gathered: 0 })).toBe("losses");
  });

  it("every tip is an action for the next match, never a verdict", () => {
    const tips = [
      finished({ credits: 1000 }, { produced: 5 }),
      finished({}, { produced: 5 }),
      finished({}, { gathered: 1 }),
      finished({ lost: 5 }, {}),
    ].map((state) => matchTip(state)!);
    expect(tips.map((tip) => tip.rule)).toEqual([
      "unspent-credits",
      "production-gap",
      "economy-gap",
      "losses",
    ]);
    for (const { text } of tips) {
      expect(text).toMatch(/^Next match, [a-z]/);
      expect(text).not.toMatch(/\b(should have|failed|bad|poor|mistake)\b/i);
    }
  });

  it("fast victory: no tip for a banked reserve or a smaller income", () => {
    const state = createGame();
    const hq = headquarters(state, 0)!.id;
    for (let i = 0; i < 3; i++)
      expect(
        submitCommand(state, {
          type: "produce",
          playerId: 0,
          kind: "soldier",
          headquartersId: hq,
          tick: state.tick,
        }).ok,
      ).toBe(true);
    advance(state, 900, [1]);
    // Staged end: Red's headquarters falls, as it would to an early rush.
    headquarters(state, 1)!.health = 0;
    step(state);
    expect(state.outcome).toBe("blue");
    const [you, red] = state.players;
    // Guard the fixture: Blue banked credits but kept pace in production,
    // and Red's income was large enough for an economy tip after a loss.
    expect(you.credits).toBeGreaterThanOrEqual(UNSPENT_CREDITS_MIN);
    expect(outProduced(you, red)).toBe(false);
    expect(red.gathered).toBeGreaterThanOrEqual(
      ECONOMY_GAP_RATIO * you.gathered,
    );
    expect(you.lost).toBeLessThan(LOSSES_MIN);
    // The same counters after a defeat would earn the economy tip.
    expect(matchTip({ ...state, outcome: "red" })?.rule).toBe("economy-gap");
    expect(matchTip(state)).toBeNull();
  });

  it("gives no tip in Survival mode, for a defeat or a victory", () => {
    // Counters that earn the unspent-credits tip in a skirmish.
    const counters = (state: GameState, outcome: Outcome) => {
      Object.assign(state.players[0], ZERO, { credits: 1000 });
      Object.assign(state.players[1], ZERO, { produced: 5 });
      state.outcome = outcome;
      return state;
    };
    for (const outcome of ["red", "blue"] as const) {
      // Guard the fixture: the same counters in a skirmish do get a tip.
      expect(matchTip(counters(createGame(), outcome))?.rule).toBe(
        "unspent-credits",
      );
      const survival = counters(
        createGame(2026, undefined, "survival"),
        outcome,
      );
      expect(survival.mode).toBe("survival");
      expect(matchTip(survival), outcome).toBeNull();
    }
  });

  it("gives no tip after a Combat Laboratory fight", () => {
    const fight = createLaboratory({ squads: [["soldier"], ["soldier"]] });
    playLaboratory(fight);
    // Guard the fixture: a finished laboratory fight, as the card shows it.
    expect(fight.mode).toBe("laboratory");
    expect(fight.outcome).not.toBe("playing");
    expect(laboratoryResultText(fight)).not.toBeNull();
    // Counters that earn the unspent-credits tip in a skirmish.
    Object.assign(fight.players[0], ZERO, { credits: 1000 });
    Object.assign(fight.players[1], ZERO, { produced: 5 });
    const skirmish = finished(
      { credits: 1000 },
      { produced: 5 },
      fight.outcome,
    );
    expect(matchTip(skirmish)?.rule).toBe("unspent-credits");
    expect(matchTip(fight)).toBeNull();
  });

  it("reads state without mutating it and survives snapshot continuation", () => {
    const state = finished({ gathered: 400 }, { gathered: 900, lost: 1 });
    const before = hashState(state);
    const tip = matchTip(state);
    expect(tip?.rule).toBe("economy-gap");
    expect(hashState(state)).toBe(before);
    expect(matchTip(restore(serialize(state)))).toEqual(tip);
  });
});
