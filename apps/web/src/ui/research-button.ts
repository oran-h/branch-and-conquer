import { TICKS_PER_SECOND, type Entity, type GameState } from "@bac/shared";
import { DEFINITIONS, UPGRADES } from "@bac/content";
import {
  researchCheck,
  researchComplete,
  researchRemaining,
} from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";

const UPGRADE = "sentinel-weapons";
const DEFINITION = UPGRADES[UPGRADE];
const BONUS = DEFINITION.damageBonus;
const BASE = DEFINITIONS.soldier.damage;
const READY_TITLE = `Sentinels and Shielded Sentinels deal +${BONUS} damage per shot (${BASE} → ${BASE + BONUS}). Researches in ${DEFINITION.researchTicks / TICKS_PER_SECOND} s alongside production. Bought once; no refund.`;

export interface ResearchButtonView {
  hidden: boolean;
  disabled: boolean;
  status: string;
  title: string;
}

/** The Sentinel Weapons button for the selected headquarters, if any. */
export function researchButtonView(
  state: Readonly<GameState>,
  hqId: number | undefined,
  paused: boolean,
  started: boolean,
): ResearchButtonView {
  const ownHq = state.entities.some(
    (e) =>
      e.id === hqId &&
      e.kind === "headquarters" &&
      e.owner === 0 &&
      e.health > 0,
  );
  const check = researchCheck(state, 0, hqId, UPGRADE);
  const readyTick = state.players[0].upgrades[UPGRADE];
  const pending = state.commands.some(
    (c) => c.type === "research" && c.playerId === 0 && c.upgrade === UPGRADE,
  );
  const status = researchComplete(state, 0, UPGRADE)
    ? "Researched"
    : readyTick !== undefined
      ? `${Math.ceil(researchRemaining(state, 0, UPGRADE) / TICKS_PER_SECOND)} s`
      : pending
        ? `${DEFINITION.researchTicks / TICKS_PER_SECOND} s`
        : `◆ ${DEFINITION.cost}`;
  return {
    hidden: !ownHq,
    disabled: !started || paused || state.outcome !== "playing" || !check.ok,
    status,
    // Pausing only blocks research that could otherwise start; a reason such
    // as "already researched" stays more useful than asking to resume.
    title: !check.ok
      ? check.reason
      : paused
        ? "Resume the match to research."
        : READY_TITLE,
  };
}

/** The research button shown with headquarters selected. */
export function researchButton(): string {
  return `<button id="research-sentinel-weapons" hidden><span>${DEFINITION.name} +${BONUS}</span><span id="research-sentinel-weapons-status">◆ ${DEFINITION.cost}</span></button>`;
}

export function bindResearchButton(): void {
  $("research-sentinel-weapons").addEventListener("click", () => {
    const [headquartersId] = view.selected;
    if (
      view.selected.length === 1 &&
      headquartersId !== undefined &&
      issue({ type: "research", headquartersId, upgrade: UPGRADE })
    )
      view.message = `${DEFINITION.name} research started.`;
  });
}

// The match whose completion was last observed, so the completion message
// appears once, on the tick research finishes, and not after a restart.
let observed: { state: GameState; complete: boolean } | undefined;

export function updateResearchButton(selected: Entity[]): void {
  const complete = researchComplete(view.state, 0, UPGRADE);
  if (observed?.state === view.state && !observed.complete && complete)
    view.message = `${DEFINITION.name} research complete.`;
  observed = { state: view.state, complete };
  const button = $<HTMLButtonElement>("research-sentinel-weapons");
  const model = researchButtonView(
    view.state,
    selected.length === 1 ? selected[0]?.id : undefined,
    view.paused,
    view.started,
  );
  button.hidden = model.hidden;
  if (model.hidden) return;
  button.disabled = model.disabled;
  $("research-sentinel-weapons-status").textContent = model.status;
  button.title = model.title;
  button.setAttribute("aria-description", button.title);
}
