import { TICKS_PER_SECOND, type GameState } from "@bac/shared";
import { laboratoryResult } from "@bac/simulation";

export interface LaboratoryResultText {
  kicker: string;
  title: string;
  description: string;
}

/**
 * The result card's wording for a finished combat laboratory fight (#629),
 * or null for any other match. Blue is not "you": both squads played
 * themselves, so the card names the winning side instead of a victory.
 */
export function laboratoryResultText(
  state: GameState,
): LaboratoryResultText | null {
  if (state.mode !== "laboratory" || state.outcome === "playing") return null;
  const { outcome, ticks, sides } = laboratoryResult(state);
  const seconds = (ticks / TICKS_PER_SECOND).toFixed(1);
  const side = (name: string, index: 0 | 1) =>
    `${name} ${sides[index].survivors}/${sides[index].fielded} left (${sides[index].cost.toLocaleString()} credits)`;
  return {
    kicker:
      outcome === "draw"
        ? "NO SQUAD PREVAILED"
        : `${outcome === "blue" ? "BLUE" : "RED"} SQUAD PREVAILED`,
    title:
      outcome === "draw"
        ? "Draw."
        : outcome === "blue"
          ? "Blue wins."
          : "Red wins.",
    description: `After ${seconds} s: ${side("Blue", 0)}, ${side("Red", 1)}. One arena does not establish overall balance, and identical squads currently favor red (#343).`,
  };
}
