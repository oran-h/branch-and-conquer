import { pieceStatsText } from "./piece-stats";
import {
  TICKS_PER_SECOND,
  type Production,
  type GameState,
  type Entity,
} from "@bac/shared";
import { productionRefund, validateCommand } from "@bac/simulation";
import { DEFINITIONS, UNIT_KINDS, QUEUE_LIMIT } from "@bac/content";
import { view } from "../game/session";
import { $ } from "./dom";
import { updateProductionDetail } from "./production-detail";
function createQueueRow(id: number) {
  const element = document.createElement("div");
  element.className = "queue-item";
  element.innerHTML =
    '<span></span><strong></strong><small></small><button type="button" class="queue-cancel"></button><div aria-hidden="true"></div>';
  const [number, name, status, cancel, progress] = [...element.children] as [
    HTMLElement,
    HTMLElement,
    HTMLElement,
    HTMLButtonElement,
    HTMLElement,
  ];
  cancel.dataset.productionId = String(id);
  cancel.title =
    "The refund is based on progress when the cancellation is processed.";
  return { element, number, name, status, cancel, progress };
}

export class ProductionPanel {
  private readonly rows = new Map<number, ReturnType<typeof createQueueRow>>();

  update(state: GameState, hq: Entity | undefined): void {
    const reasons: Record<string, string> = {};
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
      const description = DEFINITIONS[kind].description;
      const stats = pieceStatsText(kind);
      button.title = reason || `Produce ${DEFINITIONS[kind].name} · ${stats}`;
      button.setAttribute(
        "aria-description",
        reason ? `${description}. ${reason}` : `${description}. ${stats}`,
      );
      reasons[kind] = reason;
      const feedback = $(`unavailable-${kind}`);
      feedback.textContent = reason;
      feedback.hidden = !reason;
    }
    updateProductionDetail(reasons);
    $("queue-count").textContent = `${hq?.queue.length ?? 0} / ${QUEUE_LIMIT}`;
    this.updateQueue(
      hq?.queue ?? [],
      view.paused || !view.started || state.outcome !== "playing",
    );
  }

  private updateQueue(items: Production[], disabled: boolean): void {
    const queue = $("queue");
    const ids = new Set(items.map((item) => item.id));
    for (const [id, row] of this.rows) {
      if (!ids.has(id)) {
        row.element.remove();
        this.rows.delete(id);
      }
    }
    if (!items.length) {
      if (!queue.firstElementChild)
        queue.innerHTML =
          '<p class="empty-queue">Queue a unit to reinforce your base.</p>';
      return;
    }
    queue.querySelector(".empty-queue")?.remove();
    items.forEach((item, index) => {
      let row = this.rows.get(item.id);
      if (!row) {
        row = createQueueRow(item.id);
        this.rows.set(item.id, row);
        queue.append(row.element);
      }
      const name = DEFINITIONS[item.kind].name;
      const refund = productionRefund(item);
      row.number.textContent = String(index + 1).padStart(2, "0");
      row.name.textContent = name;
      row.status.textContent =
        index > 0
          ? "Queued"
          : item.remaining === 0
            ? "Exit blocked"
            : `${Math.ceil(item.remaining / TICKS_PER_SECOND)}s`;
      row.cancel.textContent = `Cancel · Refund ${refund}`;
      row.cancel.setAttribute(
        "aria-label",
        `Cancel ${name} · Refund ${refund} credits`,
      );
      row.cancel.disabled = disabled;
      row.progress.style.width = `${(1 - item.remaining / item.total) * 100}%`;
    });
  }
}
