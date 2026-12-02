import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { eventFeed, feedLabel, type FeedLine } from "../game/event-feed";
import { view } from "../game/session";
import { jumpToPoint } from "../input/view-return";
import { settings } from "../settings";
import { formatMatchTime } from "./match-summary";
import { $ } from "./dom";

export function eventFeedSection(): string {
  return `<section id="event-feed" class="event-feed" aria-labelledby="event-feed-heading" hidden>
    <details id="event-feed-details" open>
      <summary id="event-feed-heading">Events</summary>
      <ol id="event-feed-list" class="event-feed-list"></ol>
    </details>
  </section>`;
}

/** Top-bar History popup for the full match log (#939). */
export function eventHistorySection(): string {
  return `<div id="event-history-popover" class="event-history-popover" hidden>
    <section id="event-history" class="event-history" aria-label="Event history">
      <div class="event-history-heading">
        <h2 id="event-history-title">Event history</h2>
        <button id="event-history-close" type="button" class="icon-button" aria-label="Close event history">×</button>
      </div>
      <div class="event-history-body">
        <label class="event-history-filter" for="event-history-filter">Show
          <select id="event-history-filter">
            <option value="all">All</option>
            <option value="combat">Combat</option>
            <option value="economy">Economy</option>
            <option value="production">Production</option>
          </select>
        </label>
        <p id="event-history-empty" hidden>No events in this category.</p>
        <ol id="event-history-list" class="event-feed-list"></ol>
      </div>
    </section>
  </div>`;
}

export function resetEventFeedDisclosure(): void {
  $<HTMLDetailsElement>("event-feed-details").open = true;
}

let shown = "";
let historyShown = "";

export function resetEventHistoryFilter(): void {
  $<HTMLSelectElement>("event-history-filter").value = "all";
  closeEventHistory();
}

function category(kind: FeedLine["kind"]): string {
  if (kind === "delivery" || kind === "crystal-low") return "economy";
  if (
    kind === "building-finished" ||
    kind === "unit-produced" ||
    kind === "research"
  )
    return "production";
  return "combat";
}

function historyOpen(): boolean {
  return !$("event-history-popover").hidden;
}

export function closeEventHistory(): void {
  const popover = $("event-history-popover");
  const toggle = $<HTMLButtonElement>("event-history-toggle");
  if (popover.hidden) return;
  const active = document.activeElement;
  const restore =
    active instanceof Node && (popover.contains(active) || active === toggle);
  popover.hidden = true;
  toggle.setAttribute("aria-expanded", "false");
  if (restore && !toggle.hidden) toggle.focus();
}

function openEventHistory(): void {
  const popover = $("event-history-popover");
  const toggle = $<HTMLButtonElement>("event-history-toggle");
  popover.hidden = false;
  toggle.setAttribute("aria-expanded", "true");
  historyShown = "";
  updateHistory();
}

function updateHistory(): void {
  const toggle = $<HTMLButtonElement>("event-history-toggle");
  toggle.hidden = !view.started;
  if (!view.started) {
    closeEventHistory();
    historyShown = "";
    return;
  }
  if (!historyOpen()) return;
  const filter = $<HTMLSelectElement>("event-history-filter").value;
  const lines = eventFeed
    .history()
    .filter((line) => filter === "all" || category(line.kind) === filter);
  const key = `${filter}:${lines.map((line) => `${line.id}:${feedLabel(line)}`).join("|")}`;
  if (key === historyShown) return;
  historyShown = key;
  $("event-history-empty").hidden = lines.length > 0;
  const list = $("event-history-list");
  const ids = new Set(lines.map((line) => String(line.id)));
  for (const item of Array.from(list.children)) {
    if (!ids.has((item.firstElementChild as HTMLElement).dataset.line!))
      item.remove();
  }
  for (const line of lines) {
    const existing = list.querySelector<HTMLButtonElement>(
      `button[data-line="${line.id}"]`,
    );
    if (existing) {
      existing.querySelector("time")!.textContent = formatMatchTime(line.tick);
      existing.querySelector("span")!.textContent = line.text;
    } else {
      const following = lines
        .slice(lines.indexOf(line) + 1)
        .map(
          (next) =>
            list.querySelector(`button[data-line="${next.id}"]`)?.parentElement,
        )
        .find(Boolean);
      list.insertBefore(lineItem(line), following ?? null);
    }
  }
}

/** Redraws the list only when a line appears, merges or fades. */
export function updateEventFeed(): void {
  updateHistory();
  const showLive = settings().showLiveEvents;
  const lines =
    view.started && showLive ? eventFeed.visible(view.state.tick) : [];
  const key = `${showLive}:${lines.map((l) => `${l.id}:${feedLabel(l)}`).join("|")}`;
  if (key === shown) return;
  shown = key;
  const list = $("event-feed-list");
  $("event-feed").hidden = !lines.length;
  list.replaceChildren(...lines.map(lineItem));
}

function lineItem(line: FeedLine): HTMLLIElement {
  const item = document.createElement("li"),
    button = document.createElement("button"),
    time = document.createElement("time"),
    text = document.createElement("span");
  button.type = "button";
  button.dataset.line = String(line.id);
  button.dataset.kind = line.kind;
  button.title = "Jump to where it happened";
  time.textContent = formatMatchTime(line.tick);
  text.textContent = line.text;
  button.append(time, text);
  item.append(button);
  return item;
}

export function bindEventFeed(camera: () => BattlefieldCamera): void {
  const toggle = $<HTMLButtonElement>("event-history-toggle");
  const popover = $("event-history-popover");
  toggle.addEventListener("click", () => {
    if (historyOpen()) closeEventHistory();
    else openEventHistory();
  });
  $("event-history-close").addEventListener("click", closeEventHistory);
  $("event-history-filter").addEventListener("change", () => {
    historyShown = "";
    updateHistory();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!historyOpen()) return;
    const target = event.target as Node | null;
    if (target && (popover.contains(target) || toggle.contains(target as Node)))
      return;
    closeEventHistory();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && historyOpen()) {
      closeEventHistory();
      event.stopPropagation();
    }
  });
  const jump = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      "button[data-line]",
    );
    if (!button) return;
    const line = eventFeed
      .history()
      .find((l) => String(l.id) === button.dataset.line);
    if (line) jumpToPoint(camera(), line.at);
  };
  $("event-feed-list").addEventListener("click", jump);
  $("event-history-list").addEventListener("click", jump);
}
