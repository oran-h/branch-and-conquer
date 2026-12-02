import type { GameState } from "@bac/shared";
import { $ } from "./dom";
import { SUMMARY_ROWS } from "./match-summary";

/**
 * Screen-reader announcement of a finished match (#334): its outcome, match
 * time, summary and coaching tip, read once per result.
 *
 * A polite, atomic live region that stays in the page outside the result
 * overlay and is never hidden: screen readers may skip a region whose text
 * changes in the same moment it becomes visible, as the overlay does.
 */
export function resultAnnouncementRegion(): string {
  return `<p id="result-announcement" class="result-announcement" role="status" aria-live="polite" aria-atomic="true"></p>`;
}

export interface ResultAnnouncement {
  /** The card's eyebrow, e.g. "SKIRMISH COMPLETE". */
  heading: string;
  title: string;
  description: string;
  time: string;
  /** Summary rows, with the values formatted as the table shows them. */
  rows: { label: string; you: string; red: string }[];
  /** The visible coaching tip, or `null` when the card shows none. */
  tip: string | null;
}

/** The sentence a screen reader hears for one result. */
export function resultAnnouncementText(result: ResultAnnouncement): string {
  // The eyebrow is uppercase on screen; read it as words, not letters.
  const heading =
    result.heading.charAt(0) + result.heading.slice(1).toLowerCase();
  return [
    `${heading}.`,
    result.title,
    result.description,
    `Match time ${result.time}.`,
    ...result.rows.map(
      ({ label, you, red }) => `${label}: you ${you}, Red ${red}.`,
    ),
    ...(result.tip ? [`Tip: ${result.tip}`] : []),
  ].join(" ");
}

/** The finished match announced last; every new match is a new state. */
let announcedFor: GameState | undefined;

/**
 * Announces the result card `showResult` has just filled, once per finished
 * match: the repeated calls for the same ended state, including the return
 * from Inspect battlefield, leave the region untouched.
 */
export function announceResult(state: GameState): void {
  if (state === announcedFor) return;
  announcedFor = state;
  const text = (id: string) => $(id).textContent ?? "";
  const tip = $("result-tip");
  $("result-announcement").textContent = resultAnnouncementText({
    heading: text("result-eyebrow"),
    title: text("result-title"),
    description: text("result-description"),
    time: text("result-time"),
    rows: SUMMARY_ROWS.map(({ key, label }) => ({
      label,
      you: text(`result-you-${key}`),
      red: text(`result-red-${key}`),
    })),
    tip: tip.hidden ? null : text("result-tip"),
  });
}

/**
 * Empties the region while no result is shown (a match in progress or the
 * main menu), so it never holds a previous match's advice and the next
 * result is a change a screen reader announces.
 */
export function clearResultAnnouncement(): void {
  const region = $("result-announcement");
  if (region.textContent) region.textContent = "";
}
