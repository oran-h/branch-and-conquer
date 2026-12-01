import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { eventFeed, feedLabel, type FeedLine } from "../game/event-feed";
import { view } from "../game/session";
import { jumpToPoint } from "../input/view-return";
import { formatMatchTime } from "./match-summary";
import { $ } from "./dom";

export function eventFeedSection(): string {
  return `<section id="event-feed" class="event-feed" aria-labelledby="event-feed-heading" hidden>
    <details id="event-feed-details" open>
      <summary id="event-feed-heading">Events</summary>
      <ol id="event-feed-list" class="event-feed-list"></ol>
    </details>
  </section><section id="event-history" class="event-history" aria-label="Event history" hidden><details id="event-history-details"><summary>Event history</summary><label for="event-history-filter">Show</label> <select id="event-history-filter"><option value="all">All</option><option value="combat">Combat</option><option value="economy">Economy</option><option value="production">Production</option></select><p id="event-history-empty" hidden>No events in this category.</p><ol id="event-history-list" class="event-feed-list"></ol></details></section>`;
}

export function resetEventFeedDisclosure(): void {
  $<HTMLDetailsElement>("event-feed-details").open = true;
}

let shown = "";
let historyShown = "";

export function resetEventHistoryFilter(): void {
  $<HTMLSelectElement>("event-history-filter").value = "all";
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

function updateHistory(): void {
  const section = $("event-history");
  section.hidden = !view.started;
  const details = $<HTMLDetailsElement>("event-history-details");
  if (!view.started) {
    details.open = false;
    historyShown = "";
    return;
  }
  if (!details.open) return;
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
  const lines = view.started ? eventFeed.visible(view.state.tick) : [];
  const key = lines.map((l) => `${l.id}:${feedLabel(l)}`).join("|");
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
  $("event-history-details").addEventListener("toggle", updateHistory);
  $("event-history-filter").addEventListener("change", updateHistory);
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
