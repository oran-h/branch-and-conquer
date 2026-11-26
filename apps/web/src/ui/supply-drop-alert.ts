import { TICKS_PER_SECOND, type GameState } from "@bac/shared";
import { SUPPLY_DROP } from "@bac/content";
import { supplyDropKind } from "@bac/simulation";
import {
  supplyDropOutcomes,
  supplyOutcomeText,
} from "../game/supply-drop-outcome";
import { supplyDropDisplay } from "../game/supply-drop-display";
import { $ } from "./dom";

const TEAM_NAMES = ["Blue", "Red"] as const;
const TEAM_STATES = ["blue", "red"] as const;

const clock = (ticks: number): string => {
  const seconds = Math.ceil(ticks / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/**
 * The supply status line above the minimap. It writes the `role="status"`
 * element `#supply-alert` of the match layout, whose text names the crate's
 * state and its countdown, so the state reads without colour; `data-state`
 * is `announced`, `neutral`, `contested`, `blue`, `red` or empty when there
 * is no crate. It reads Blue's observation (`observe(state, 0)`), so a hold
 * on a crate tile Blue has not explored reads as open.
 *
 * Screen readers hear each state change once, including the time at that
 * moment. The countdown then refreshes every second while the region is
 * `aria-live="off"`, so it is not announced again each second but stays in
 * the text for anyone who reads the status.
 */
export class SupplyDropAlert {
  private readonly element = $("supply-alert");
  /** `data-state|data-phase` of the text shown; empty status at first. */
  private key = "|";

  /** `state` is Blue's observation, as the minimap draws it. */
  update(state: Readonly<GameState>): void {
    // The result screen and the final battlefield show no crate status,
    // even when a crate was still out when the match ended.
    if (state.outcome !== "playing") {
      this.show("", "", "");
      return;
    }
    const display = supplyDropDisplay(state);
    // A healing crate (#421) is named as such from its announcement on.
    const healing =
      !!state.supplyDrop && supplyDropKind(state.supplyDrop) === "healing";
    const crate = healing ? "Healing crate" : "Supply crate";
    switch (display.kind) {
      case "announced":
        this.show(
          "announced",
          "announced",
          `${healing ? "Healing" : "Supply"} drop in ${clock(display.ticksRemaining)}`,
        );
        return;
      case "neutral":
        this.show(
          "neutral",
          "landed",
          `${crate} open · expires ${clock(display.ticksRemaining)}`,
        );
        return;
      case "contested":
        this.show(
          "contested",
          "landed",
          `${crate} contested · expires ${clock(display.ticksRemaining)}`,
        );
        return;
      case "held": {
        const seconds = Math.ceil(
          (SUPPLY_DROP.captureTicks - display.progress) / TICKS_PER_SECOND,
        );
        this.show(
          TEAM_STATES[display.holder],
          "landed",
          `${TEAM_NAMES[display.holder]} holding the ${healing ? "healing " : ""}crate · ${seconds} s`,
        );
        return;
      }
    }
    const outcome = supplyDropOutcomes.active(state.tick);
    if (!outcome) {
      this.show("", "", "");
      return;
    }
    const text = supplyOutcomeText(outcome, state);
    this.show(
      "",
      outcome.kind === "expired"
        ? "expired"
        : outcome.owner === 0
          ? "captured"
          : text === "Supply crate claimed"
            ? "claimed"
            : "lost",
      text,
    );
  }

  /**
   * Writes the text when it changes. A new state or phase is announced; a
   * countdown step within the same state is written with the live region
   * off.
   */
  private show(dataState: string, phase: string, text: string): void {
    const key = `${dataState}|${phase}`;
    const changed = key !== this.key;
    if (!changed && this.element.textContent === text) return;
    this.element.setAttribute("aria-live", changed ? "polite" : "off");
    this.key = key;
    this.element.textContent = text;
    this.element.dataset.state = dataState;
    this.element.dataset.phase = phase;
  }
}
