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
  productionCheck,
  PRODUCTION_CREDIT_REASON,
  PRODUCTION_CAPACITY_REASON,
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
    '<span></span><canvas class="queue-thumb" aria-hidden="true"></canvas><strong><span></span><span class="queue-quantity" hidden></span></strong><small></small><span class="queue-order-actions" hidden><button type="button" class="queue-up">↑</button><button type="button" class="queue-down">↓</button></span><button type="button" class="queue-cancel">✕</button><div aria-hidden="true"></div>';
  const [number, thumb, label, status, actions, cancel, progress] = [
    ...element.children,
  ] as [
    HTMLElement,
    HTMLCanvasElement,
    HTMLElement,
    HTMLElement,
    HTMLElement,
    HTMLButtonElement,
    HTMLElement,
  ];
  const [name, quantity] = [...label.children] as [HTMLElement, HTMLElement];
  name.textContent = DEFINITIONS[kind].name;
  cancel.title =
    "Cancel the newest order in this row. The refund is based on progress when the cancellation is processed.";
  const up = actions.querySelector<HTMLButtonElement>(".queue-up")!;
  const down = actions.querySelector<HTMLButtonElement>(".queue-down")!;
  up.setAttribute(
    "aria-label",
    `Move ${DEFINITIONS[kind].name} earlier in queue`,
  );
  down.setAttribute(
    "aria-label",
    `Move ${DEFINITIONS[kind].name} later in queue`,
  );
  return {
    element,
    number,
    thumb,
    quantity,
    status,
    actions,
    up,
    down,
    cancel,
    progress,
  };
}

export class ProductionPanel {
  private readonly rows = new Map<
    number | Production["kind"],
    ReturnType<typeof createQueueRow>
  >();
  private atPort = false;
  private baseTabId = "production-group-toggle-infantry";
  private showIndividual = false;

  constructor(private readonly scene: Phaser.Scene) {
    $<HTMLButtonElement>("queue-individual").onclick = () => {
      this.showIndividual = !this.showIndividual;
    };
  }

  /**
   * `hq` is the building that trains units now: the headquarters, or the
   * Port that is selected. Naval Ports also list their local Harvesters.
   */
  update(state: GameState, hq: Entity | undefined): void {
    const disabled =
      view.paused || !view.started || state.outcome !== "playing";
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
      const choice = button.closest<HTMLElement>(".production-choice");
      if (choice) choice.hidden = button.hidden;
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
      const repeat = document.querySelector<HTMLButtonElement>(
        `#repeat-${kind}`,
      );
      if (repeat) {
        const active = hq?.repeat === kind;
        repeat.disabled =
          disabled || hq?.kind !== "headquarters" || hq.health <= 0;
        repeat.setAttribute("aria-pressed", String(active));
        repeat.title = active
          ? "Stop repeat production"
          : `Repeat ${DEFINITIONS[kind].name}`;
      }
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
    this.updateRepeatStatus(state, hq);
    this.updateQueue(
      (hq?.queue ?? []).map((item) => {
        if (productionHasStarted(item)) return item;
        const total = productionDuration(state, hq, item.kind, item.total);
        return { ...item, total, remaining: total };
      }),
      disabled,
      hq?.kind === "headquarters",
      !!hq?.repeat,
    );
  }

  private updateRepeatStatus(state: GameState, hq: Entity | undefined): void {
    const element = $("repeat-status");
    let status = "";
    if (hq?.repeat) {
      status = `Repeating ${DEFINITIONS[hq.repeat].name}`;
      if (hq.queue.length === 0) {
        const check = productionCheck(state, hq, hq.repeat);
        if (!check.ok && check.reason === PRODUCTION_CREDIT_REASON)
          status += ": waiting for credits";
        if (!check.ok && check.reason === PRODUCTION_CAPACITY_REASON)
          status += ": waiting for unit capacity";
      }
    }
    element.hidden = !status;
    if (element.textContent !== status) element.textContent = status;
  }

  private updateQueue(
    items: Production[],
    disabled: boolean,
    isHeadquarters: boolean,
    repeating: boolean,
  ): void {
    const queue = $("queue");
    const focused = document.activeElement;
    const focusedRow =
      focused instanceof HTMLButtonElement && queue.contains(focused)
        ? focused.closest(".queue-item")
        : null;
    const hasDuplicates =
      new Set(items.map(({ kind }) => kind)).size < items.length;
    const toggle = $("queue-individual");
    toggle.hidden = !isHeadquarters || !hasDuplicates;
    const individual =
      isHeadquarters && (!hasDuplicates || this.showIndividual);
    toggle.setAttribute("aria-pressed", String(this.showIndividual));
    queue.classList.toggle("is-empty", !items.length);
    const groups = new Map<
      number | Production["kind"],
      { firstIndex: number; newest: Production; count: number }
    >();
    items.forEach((item, index) => {
      const key = individual ? item.id : item.kind;
      const group = groups.get(key);
      if (group) {
        group.newest = item;
        group.count++;
      } else {
        groups.set(key, { firstIndex: index, newest: item, count: 1 });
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
    for (const [key, { firstIndex, newest, count }] of groups) {
      const next = items[firstIndex]!;
      const { kind } = next;
      let row = this.rows.get(key);
      if (!row) {
        row = createQueueRow(kind);
        drawPortrait(this.scene, kind, 0, row.thumb);
        this.rows.set(key, row);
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
      const refundLabel = `Cancel ${targetName}${repeating ? " and stop repeat" : ""} · Refund ${refund} credits`;
      if (row.cancel.getAttribute("aria-label") !== refundLabel)
        row.cancel.setAttribute("aria-label", refundLabel);
      if (row.cancel.title !== refundLabel) row.cancel.title = refundLabel;
      row.actions.hidden = !individual;
      const earlier =
        individual && firstIndex > 1 ? items[firstIndex - 1] : undefined;
      const later =
        individual && firstIndex > 0 ? items[firstIndex + 1] : undefined;
      row.up.disabled = disabled || !earlier;
      row.down.disabled = disabled || !later;
      row.up.dataset.productionId = cancelTarget;
      row.down.dataset.productionId = cancelTarget;
      row.up.dataset.adjacentId = earlier ? String(earlier.id) : "";
      row.down.dataset.adjacentId = later ? String(later.id) : "";
      if (row.cancel.disabled !== disabled) row.cancel.disabled = disabled;
      row.progress.style.width = `${(1 - next.remaining / next.total) * 100}%`;
      if (
        focused instanceof HTMLButtonElement &&
        focusedRow === row.element &&
        (document.activeElement === document.body ||
          document.activeElement === focused)
      ) {
        // Moving an existing row can blur its button. At a queue boundary,
        // use the other arrow, or Cancel if neither arrow is available.
        const target = focused.disabled
          ? [row.up, row.down, row.cancel].find((button) => !button.disabled)
          : focused;
        if (target && document.activeElement !== target) target.focus();
      }
    }
  }
}
