import {
  TICKS_PER_SECOND,
  type Entity,
  type GameState,
  type UpgradeKind,
} from "@bac/shared";
import { DEFINITIONS, UPGRADES, UPGRADE_KINDS } from "@bac/content";
import {
  researchCheck,
  researchComplete,
  researchRemaining,
} from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";

const WEAPONS = UPGRADES["sentinel-weapons"];
const EFFICIENCY = UPGRADES["production-efficiency"];
const BONUS = WEAPONS.damageBonus;
const BASE = DEFINITIONS.soldier.damage;
const READY_TITLES: Record<UpgradeKind, string> = {
  "sentinel-weapons": `Sentinels and Shielded Sentinels deal +${BONUS} damage per shot (${BASE} → ${BASE + BONUS}). Researches in ${WEAPONS.researchTicks / TICKS_PER_SECOND} s alongside production. Bought once; no refund.`,
  "production-efficiency": `New headquarters jobs take ${100 - EFFICIENCY.productionDurationPercent!}% less time, rounded up to a whole tick. Waiting jobs benefit when they start. Running jobs keep their timing. Researches in ${EFFICIENCY.researchTicks / TICKS_PER_SECOND} s alongside production. Bought once, with no refund.`,
};

export interface ResearchButtonView {
  hidden: boolean;
  disabled: boolean;
  status: string;
  title: string;
}

/** A research button for the selected headquarters, if any. */
export function researchButtonView(
  state: Readonly<GameState>,
  hqId: number | undefined,
  paused: boolean,
  started: boolean,
  upgrade: UpgradeKind = "sentinel-weapons",
): ResearchButtonView {
  const definition = UPGRADES[upgrade];
  const ownHq = state.entities.some(
    (e) =>
      e.id === hqId &&
      e.kind === "headquarters" &&
      e.owner === 0 &&
      e.health > 0,
  );
  const check = researchCheck(state, 0, hqId, upgrade);
  const readyTick = state.players[0].upgrades[upgrade];
  const pending = state.commands.some(
    (c) => c.type === "research" && c.playerId === 0 && c.upgrade === upgrade,
  );
  const status = researchComplete(state, 0, upgrade)
    ? "Researched"
    : readyTick !== undefined
      ? `${Math.ceil(researchRemaining(state, 0, upgrade) / TICKS_PER_SECOND)} s`
      : pending
        ? `${definition.researchTicks / TICKS_PER_SECOND} s`
        : `◆ ${definition.cost}`;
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
        : READY_TITLES[upgrade],
  };
}

/** The research button shown with headquarters selected. */
export function researchButton(): string {
  return UPGRADE_KINDS.map((upgrade) => {
    const definition = UPGRADES[upgrade];
    const label =
      definition.damageBonus > 0
        ? `${definition.name} +${definition.damageBonus}`
        : definition.name;
    return `<button id="research-${upgrade}" hidden><span>${label}</span><span id="research-${upgrade}-status">◆ ${definition.cost}</span></button>`;
  }).join("");
}

export function bindResearchButton(): void {
  for (const upgrade of UPGRADE_KINDS)
    $(`research-${upgrade}`).addEventListener("click", () => {
      const [headquartersId] = view.selected;
      if (
        view.selected.length === 1 &&
        headquartersId !== undefined &&
        issue({ type: "research", headquartersId, upgrade })
      )
        view.message = `${UPGRADES[upgrade].name} research started.`;
    });
}

// The match whose completion was last observed, so the completion message
// appears once, on the tick research finishes, and not after a restart.
let observed: { state: GameState; complete: Set<UpgradeKind> } | undefined;

export function updateResearchButton(selected: Entity[]): void {
  const complete = new Set(
    UPGRADE_KINDS.filter((upgrade) => researchComplete(view.state, 0, upgrade)),
  );
  if (observed?.state === view.state)
    for (const upgrade of complete)
      if (!observed.complete.has(upgrade))
        view.message = `${UPGRADES[upgrade].name} research complete.`;
  observed = { state: view.state, complete };
  for (const upgrade of UPGRADE_KINDS) {
    const button = $<HTMLButtonElement>(`research-${upgrade}`);
    const model = researchButtonView(
      view.state,
      selected.length === 1 ? selected[0]?.id : undefined,
      view.paused,
      view.started,
      upgrade,
    );
    button.hidden = model.hidden;
    if (model.hidden) continue;
    button.disabled = model.disabled;
    $(`research-${upgrade}-status`).textContent = model.status;
    button.title = model.title;
    button.setAttribute("aria-description", button.title);
  }
}
