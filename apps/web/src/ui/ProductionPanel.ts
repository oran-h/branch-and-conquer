import { TICKS_PER_SECOND, type GameState, type Entity } from "@bac/shared";
import {
  productionCheck,
  productionRefund,
  validateCommand,
} from "@bac/simulation";
import { DEFINITIONS, UNIT_KINDS, QUEUE_LIMIT } from "@bac/content";
import { view } from "../game/session";
import { $, escapeHtml } from "./dom";
export class ProductionPanel {
  update(state: GameState, hq: Entity | undefined): void {
    const canControl =
      view.started &&
      !view.paused &&
      state.outcome === "playing" &&
      !!hq &&
      hq.health > 0;
    for (const kind of UNIT_KINDS) {
      const validation = validateCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq?.id,
        kind,
      });
      const reason = !view.started
        ? "Start the match to produce units."
        : view.paused
          ? "Resume the match to produce units."
          : validation.ok
            ? ""
            : validation.reason;
      const button = $<HTMLButtonElement>(`produce-${kind}`);
      button.disabled = !!reason;
      button.title = reason || `Produce ${DEFINITIONS[kind].name}`;
      button.setAttribute(
        "aria-description",
        reason || `Produce ${DEFINITIONS[kind].name}`,
      );
      const repeat = $<HTMLButtonElement>(`repeat-${kind}`);
      repeat.disabled = !canControl;
      repeat.setAttribute("aria-pressed", String(hq?.repeat === kind));
      const feedback = $(`unavailable-${kind}`);
      feedback.textContent = reason;
      feedback.hidden = !reason;
    }
    const repeatStatus = $("repeat-status");
    let status = "";
    if (hq?.repeat) {
      status = `Repeating ${DEFINITIONS[hq.repeat].name}`;
      if (hq.queue.length === 0) {
        const check = productionCheck(state, hq, hq.repeat);
        if (!check.ok && check.reason === "Not enough credits.")
          status += ": waiting for credits";
        if (!check.ok && check.reason === "Unit capacity reached.")
          status += ": waiting for unit capacity";
      }
    }
    repeatStatus.hidden = !status;
    if (repeatStatus.textContent !== status) repeatStatus.textContent = status;
    $("queue-count").textContent = `${hq?.queue.length ?? 0} / ${QUEUE_LIMIT}`;
    $("queue").innerHTML = hq?.queue.length
      ? hq.queue
          .map(
            (p, i) =>
              `<div class="queue-item"><span>${String(i + 1).padStart(2, "0")}</span><strong>${escapeHtml(DEFINITIONS[p.kind].name)}</strong><small>${i === 0 ? (p.remaining === 0 ? "Exit blocked" : `${Math.ceil(p.remaining / TICKS_PER_SECOND)}s`) : "Queued"}</small><div style="width:${(1 - p.remaining / p.total) * 100}%"></div></div>`,
          )
          .join("")
      : '<p class="empty-queue">Queue a unit to reinforce your base.</p>';
    const last = hq?.queue.at(-1);
    const cancel = $<HTMLButtonElement>("cancel-production");
    cancel.hidden = !last && !hq?.repeat;
    cancel.disabled = !canControl;
    if (last)
      cancel.textContent = `Cancel ${DEFINITIONS[last.kind].name} · Refund ${productionRefund(last)} credits`;
    else cancel.textContent = "Stop repeat production";
    cancel.title = hq?.repeat
      ? "Stop repeat production. If a unit is queued, cancel the last one."
      : "Refund for the last unit at its current progress. Training continues until the cancellation is processed.";
  }
}
