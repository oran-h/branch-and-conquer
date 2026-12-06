import type { GameState, PlayerState } from "@bac/shared";
import { laboratoryResultText } from "./laboratory-result";
import { survivalResult } from "./survival";

/**
 * Rule 1: Blue ends the match holding at least this many credits while Red
 * out-produced it (rule 2's gap). A balance alone may be an intended reserve.
 */
export const UNSPENT_CREDITS_MIN = 1000;
/** Rule 2: Red produced at least this many times Blue's units… */
export const PRODUCTION_GAP_RATIO = 2;
/** …and at least this many more units in absolute terms. */
export const PRODUCTION_GAP_MIN = 5;
/** Rule 3: Red gathered at least this many times Blue's credits. */
export const ECONOMY_GAP_RATIO = 1.5;
/** Rule 4: Blue lost at least this many times Red's units and buildings… */
export const LOSSES_RATIO = 2;
/** …and at least this many in absolute terms. */
export const LOSSES_MIN = 5;

export type MatchTipRule =
  "unspent-credits" | "production-gap" | "economy-gap" | "losses";

export interface MatchTip {
  rule: MatchTipRule;
  text: string;
}

/**
 * The browser's locale, exactly like the summary table in `result-screen.ts`,
 * so the tip and the table never show the same number differently.
 */
const format = (value: number) => value.toLocaleString();

const productionGap = (you: PlayerState, red: PlayerState) =>
  red.produced >= PRODUCTION_GAP_RATIO * you.produced &&
  red.produced - you.produced >= PRODUCTION_GAP_MIN;

/**
 * Red's production against Blue's, ending a tip's sentence. "to your 0"
 * reads oddly, so a Blue that produced nothing is named in words.
 */
const producedAgainst = (you: PlayerState, red: PlayerState, joiner: string) =>
  you.produced === 0
    ? `Red produced ${format(red.produced)} units ${joiner} you produced none`
    : `Red produced ${format(red.produced)} units to your ${format(you.produced)}`;

/**
 * One coaching tip for the result screen, chosen from Blue's (`players[0]`)
 * final counters against Red's (`players[1]`). Rules are checked in priority
 * order and the first match wins; `null` when none applies. A Survival match
 * or a Combat Laboratory fight gets no tip, and the economy rule does not
 * apply to a victory. Each tip leads with one action for the next match,
 * followed by the numbers behind it.
 * Read-only, like `matchSummary`.
 */
export function matchTip(state: GameState): MatchTip | null {
  // The rules compare two skirmish armies, not Blue against scheduled waves
  // or two laboratory squads. Same checks the result screen uses to hide
  // personal bests in Survival and the Combat Laboratory (#629).
  if (survivalResult(state) || laboratoryResultText(state)) return null;
  const [you, red] = state.players;
  const outProduced = productionGap(you, red);

  if (outProduced && you.credits >= UNSPENT_CREDITS_MIN)
    return {
      rule: "unspent-credits",
      text: `Next match, turn banked credits into units: you ended with ${format(you.credits)} credits while ${producedAgainst(you, red, "and")}.`,
    };

  if (outProduced)
    return {
      rule: "production-gap",
      text: `Next match, keep your headquarters producing: ${producedAgainst(you, red, "while")}.`,
    };

  // Skipped after a victory: winning on less income is not a gap to repair.
  // Requiring some income keeps a match where nobody gathered (0 vs 0) out.
  if (
    state.outcome !== "blue" &&
    red.gathered > 0 &&
    red.gathered >= ECONOMY_GAP_RATIO * you.gathered
  )
    return {
      rule: "economy-gap",
      text: `Next match, train extra Harvesters early: Red gathered ${format(red.gathered)} credits to your ${format(you.gathered)}.`,
    };

  if (you.lost >= LOSSES_RATIO * red.lost && you.lost >= LOSSES_MIN)
    return {
      rule: "losses",
      text: `Next match, attack in groups and pull damaged units back: you lost ${format(you.lost)} units and buildings to Red's ${format(red.lost)}.`,
    };

  return null;
}
