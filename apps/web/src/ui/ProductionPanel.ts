import type Phaser from "phaser";
import { pieceStatsText } from "./piece-stats";
import {
  TICKS_PER_SECOND,
  type Production,
  type GameState,
  type Entity,
} from "@bac/shared";
import {
  availableCredits,
  productionDuration,
  productionHasStarted,
  productionPrice,
  productionRefund,
  validateCommand,
} from "@bac/simulation";
import {
  DEFINITIONS,
  availableInMode,
  UNIT_KINDS,
  QUEUE_LIMIT,
  isHarvester,
  producerSupports,
} from "@bac/content";
import { drawPortrait } from "../art/portraits";
import { view } from "../game/session";
import { productionBatchSize } from "../input/production";
import { $ } from "./dom";
import { updateProductionDetail } from "./production-detail";
import { NOT_ENOUGH_CREDITS, shortfallText } from "./credit-shortfall";
import { crystalIncome } from "../game/crystal-income";
import { productionQueueStatuses } from "./production-queue-eta";
import { productionGroupOf } from "./production-groups";
import { activateProductionTab } from "./command-tabs";
function createQueueRow(kind: Production["kind"]) {
  const element = document.createElement("div");
  element.className = "queue-item";
  element.innerHTML =
    '<span></span><canvas class="queue-thumb" aria-hidden="true"></canvas><strong><span></span><span class="queue-quantity" hidden></span></strong><small></small><button type="button" class="queue-cancel">✕</button><div aria-hidden="true"></div>';
  const [number, thumb, label, status, cancel, progress] = [
    ...element.children,
  ] as [
    HTMLElement,
    HTMLCanvasElement,
    HTMLElement,
    HTMLElement,
    HTMLButtonElement,
    HTMLElement,
  ];
  const [name, quantity] = [...label.children] as [HTMLElement, HTMLElement];
  name.textContent = DEFINITIONS[kind].name;
  cancel.title =
    "Cancel the newest order in this row. The refund is based on progress when the cancellation is processed.";
  return { element, number, thumb, quantity, status, cancel, progress };
}

export class ProductionPanel {
  private readonly rows = new Map<
    Production["kind"],
    ReturnType<typeof createQueueRow>
  >();
  private atPort = false;
  private baseTabId = "production-group-toggle-infantry";
  constructor(private readonly scene: Phaser.Scene) {}

  /**
   * `hq` is the building that trains units now: the headquarters, or the
   * Port that is selected. Naval Ports also list their local Harvesters.
   */
  update(state: GameState, hq: Entity | undefined): void {
    const atPort = hq?.kind === "port";
    if (atPort && !this.atPort) {
      const activeBase = document.querySelector<HTMLButtonElement>(
        '.production-group:not([hidden]) > .production-group-toggle[aria-expanded="true"]',
      );
      if (activeBase) this.baseTabId = activeBase.id;
    }
    const islandEconomy = atPort && state.mode === "naval";
    const grid = $("production-grid");
    const previousProducer = grid.dataset.producer;
    grid.dataset.producer = islandEconomy
      ? "naval-port"
      : atPort
        ? "port"
        : "headquarters";
    for (const section of document.querySelectorAll<HTMLElement>(
      ".production-group",
    ))
      section.hidden =
        (atPort
          ? section.dataset.group !== "ships" &&
            !(islandEconomy && section.dataset.group === "support")
          : section.dataset.group === "ships") ||
        (state.mode === "naval" &&
          ![
            "ships",
            "infantry",
            "support",
            "buildings",
            "abilities",
            "upgrades",
          ].includes(section.dataset.group ?? ""));
    if (
      atPort &&
      (!this.atPort || previousProducer !== grid.dataset.producer)
    ) {
      activateProductionTab(
        grid,
        $<HTMLButtonElement>("production-group-toggle-ships"),
      );
    } else if (!atPort && (this.atPort || previousProducer === "naval-port")) {
      const previous = $<HTMLButtonElement>(this.baseTabId);
      activateProductionTab(
        grid,
        previous.closest<HTMLElement>(".production-group")?.hidden
          ? $<HTMLButtonElement>("production-group-toggle-infantry")
          : previous,
      );
    }
    this.atPort = atPort;
    $("production-title").textContent = atPort
      ? "Port production"
      : "Base production";
    const batch = productionBatchSize();
    const batch1 = $<HTMLButtonElement>("batch-1");
    const batch5 = $<HTMLButtonElement>("batch-5");
    batch1.classList.toggle("active", batch === 1);
    batch1.setAttribute("aria-pressed", String(batch === 1));
    batch5.classList.toggle("active", batch === 5);
    batch5.setAttribute("aria-pressed", String(batch === 5));
    const reasons: Record<string, string> = {};
    const shortfalls: Record<string, string> = {};
    const credits = availableCredits(state, 0);
    // Orders sent but not applied yet already count toward the next price.
    const pendingHarvests = state.commands.filter(
      (c) => c.type === "produce" && c.playerId === 0 && isHarvester(c.kind),
    ).length;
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
      button.hidden =
        !availableInMode(kind, state.mode) ||
        (atPort && !producerSupports(kind, "port", state.mode));
      button.disabled = !!reason;
      button.classList.toggle("no-credits", reason === "Not enough credits.");
      const duration = productionDuration(state, hq, kind) / TICKS_PER_SECOND;
      button.querySelector<HTMLElement>(".unit-time")!.textContent =
        `${duration} sec`;
      const description = DEFINITIONS[kind].description;
      const stats = pieceStatsText(kind);
      // Harvest units grow dearer beyond the first two (#278).
      const price = productionPrice(state, 0, kind, pendingHarvests);
      const cost = button.querySelector(".unit-cost");
      if (isHarvester(kind) && cost && cost.textContent !== `◆ ${price}`)
        cost.textContent = `◆ ${price}`;
      const priced = isHarvester(kind) ? ` · ◆ ${price}` : "";
      const timing = `${duration} sec training`;
      button.title =
        reason ||
        `Produce ${DEFINITIONS[kind].name}${priced} · ${timing} · ${stats} · Shift+click: ×5`;
      button.setAttribute(
        "aria-description",
        reason
          ? `${description}. ${reason}`
          : `${description}. ${timing}. ${stats}`,
      );
      // The detail line speaks only for the tiles shown: ships at a port,
      // everything else at the headquarters (#347).
      if (
        !button.hidden &&
        (atPort
          ? producerSupports(kind, "port", state.mode)
          : productionGroupOf(kind) !== "ships")
      ) {
        reasons[kind] = reason;
        if (reason === NOT_ENOUGH_CREDITS)
          shortfalls[kind] = shortfallText(price - credits, crystalIncome.rate);
      }
      const feedback = $(`unavailable-${kind}`);
      feedback.textContent = reason;
      feedback.hidden = !reason;
    }
    for (const section of document.querySelectorAll<HTMLElement>(
      ".production-group",
    )) {
      const count = section.querySelector(".production-group-count");
      if (count)
        count.textContent = String(
          section.querySelectorAll(".production-button:not([hidden])").length,
        );
    }
    updateProductionDetail(reasons, shortfalls);
    $("queue-count").textContent = `${hq?.queue.length ?? 0} / ${QUEUE_LIMIT}`;
    this.updateQueue(
      (hq?.queue ?? []).map((item) => {
        if (productionHasStarted(item)) return item;
        const total = productionDuration(state, hq, item.kind, item.total);
        return { ...item, total, remaining: total };
      }),
      view.paused || !view.started || state.outcome !== "playing",
    );
  }

  private updateQueue(items: Production[], disabled: boolean): void {
    const queue = $("queue");
    queue.classList.toggle("is-empty", !items.length);
    const groups = new Map<
      Production["kind"],
      { firstIndex: number; newest: Production; count: number }
    >();
    items.forEach((item, index) => {
      const group = groups.get(item.kind);
      if (group) {
        group.newest = item;
        group.count++;
      } else {
        groups.set(item.kind, { firstIndex: index, newest: item, count: 1 });
      }
    });
    for (const [kind, row] of this.rows) {
      if (!groups.has(kind)) {
        row.element.remove();
        this.rows.delete(kind);
      }
    }
    if (!items.length) {
      if (!queue.firstElementChild)
        queue.innerHTML =
          '<p class="empty-queue">Queue a unit to reinforce your base.</p>';
      return;
    }
    queue.querySelector(".empty-queue")?.remove();
    const statuses = productionQueueStatuses(items);
    let rowIndex = 0;
    for (const [kind, { firstIndex, newest, count }] of groups) {
      const next = items[firstIndex]!;
      let row = this.rows.get(kind);
      if (!row) {
        row = createQueueRow(kind);
        drawPortrait(this.scene, kind, 0, row.thumb);
        this.rows.set(kind, row);
      }
      // Preserve queue order without moving unchanged DOM rows every frame.
      if (queue.children[rowIndex] !== row.element)
        queue.insertBefore(row.element, queue.children[rowIndex] ?? null);
      rowIndex++;
      const position = String(firstIndex + 1).padStart(2, "0");
      if (row.number.textContent !== position)
        row.number.textContent = position;
      const quantity = count > 1 ? ` X${count}` : "";
      if (row.quantity.textContent !== quantity)
        row.quantity.textContent = quantity;
      if (row.quantity.hidden !== (count === 1))
        row.quantity.hidden = count === 1;
      if (row.status.textContent !== statuses[firstIndex]!)
        row.status.textContent = statuses[firstIndex]!;
      const cancelTarget = String(newest.id);
      if (row.cancel.dataset.productionId !== cancelTarget)
        row.cancel.dataset.productionId = cancelTarget;
      const name = DEFINITIONS[kind].name;
      const targetName = count > 1 ? `newest ${name}` : name;
      const refund = productionRefund(newest);
      const refundLabel = `Cancel ${targetName} · Refund ${refund} credits`;
      if (row.cancel.getAttribute("aria-label") !== refundLabel)
        row.cancel.setAttribute("aria-label", refundLabel);
      if (row.cancel.disabled !== disabled) row.cancel.disabled = disabled;
      row.progress.style.width = `${(1 - next.remaining / next.total) * 100}%`;
    }
  }
}
