import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { eventFeed, feedLabel, type FeedLine } from "../game/event-feed";
import { view } from "../game/session";
import { jumpToPoint } from "../input/view-return";
import { formatMatchTime } from "./match-summary";
import { $ } from "./dom";

export function eventFeedSection(): string {
  return `<section id="event-feed" class="event-feed" aria-labelledby="event-feed-heading" hidden><h2 id="event-feed-heading">EVENTS</h2><ol id="event-feed-list" class="event-feed-list"></ol></section>`;
}

let shown = "";

/** Redraws the list only when a line appears, merges or fades. */
export function updateEventFeed(): void {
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
  $("event-feed-list").addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      "button[data-line]",
    );
    if (!button) return;
    const line = eventFeed
      .visible(view.state.tick)
      .find((l) => String(l.id) === button.dataset.line);
    if (line) jumpToPoint(camera(), line.at);
  });
}
