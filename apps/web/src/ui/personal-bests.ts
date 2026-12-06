import type { GameState } from "@bac/shared";
import {
  browserRecordStore,
  clearRecords,
  createMatchRecorder,
  loadBests,
  loadRecords,
  personalBests,
  recordOf,
  rulesetId,
  seedBests,
  type BestKind,
  type StoredBests,
} from "../records";
import { view } from "../game/session";
import { $ } from "./dom";
import { formatMatchTime } from "./match-summary";

/** The personal-bests block of the result card. */
export function personalBestsBlock(): string {
  return `<section id="result-bests" class="result-bests" aria-labelledby="result-bests-title"><div class="result-bests-head"><h3 id="result-bests-title">Personal bests</h3><span id="result-record">Matches played 0 · won 0</span><button id="clear-records" type="button" class="text-button">Clear records</button></div><p id="best-celebration" class="best-celebration" role="status" hidden>Well done! New personal best.</p><dl><div><dt>Fastest victory</dt><dd id="best-time">—</dd></div><div><dt>Fewest losses in a victory</dt><dd id="best-lost">—</dd></div></dl><p id="result-bests-partial" class="result-bests-unavailable" hidden>Older matches with these rules are no longer kept, so these totals and bests may not be all-time.</p><p id="result-bests-unavailable" class="result-bests-unavailable" hidden>Records are unavailable in this browser.</p><p id="result-bests-practice" class="result-bests-unavailable" hidden>Tutorial matches don't count toward personal bests.</p></section>`;
}

const CONFETTI_PIECES = 100;
const CONFETTI_COLORS = ["#c8e38d", "#96d0db", "#e8c66a", "#d5e5b8", "#e48a6a"];
const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Drops one short burst of confetti over the result card. It never takes
 * pointer input, removes itself when it has fallen, and is skipped for
 * players who ask for reduced motion.
 */
function dropConfetti(): void {
  document.getElementById("confetti")?.remove();
  if (reducedMotion()) return;
  const layer = document.createElement("div");
  layer.id = "confetti";
  layer.className = "confetti";
  layer.setAttribute("aria-hidden", "true");
  for (let i = 0; i < CONFETTI_PIECES; i++) {
    const piece = document.createElement("span");
    // Presentation only: randomness here never reaches the simulation.
    piece.style.setProperty("--x", `${Math.random() * 100}%`);
    piece.style.setProperty("--drift", `${(Math.random() - 0.5) * 160}px`);
    piece.style.setProperty("--delay", `${Math.random() * 1500}ms`);
    piece.style.setProperty("--spin", `${360 + Math.random() * 540}deg`);
    piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length]!;
    layer.append(piece);
  }
  layer.addEventListener("animationend", (event) => {
    if (event.target === layer.lastElementChild) layer.remove();
  });
  $("result-screen").append(layer);
  // Falls back to removal if animations never run (hidden tab, for example).
  setTimeout(() => layer.remove(), 6500);
}

/** Congratulates a player who beat an earlier best of the same rules. */
function celebrate(beaten: boolean, partial = false): void {
  const message = $("best-celebration");
  message.hidden = !beaten;
  // With partial totals an older, better match may have been dropped, so the
  // message claims only the matches still remembered (#779).
  message.textContent = partial
    ? "Well done! New best among remembered matches."
    : "Well done! New personal best.";
  if (beaten) dropConfetti();
  else document.getElementById("confetti")?.remove();
}

/** The finished match shown last, whose ruleset Clear records shows. */
let recordedFor: GameState | undefined;
/** Records each finished match once, however often its card is shown. */
const recordOnce = createMatchRecorder();

/** Shows a best, with a "New best" cue when the match just played set it. */
function showBest(id: string, text: string | undefined, isNew: boolean) {
  const cell = $(id);
  cell.textContent = text ?? "—";
  if (text && isNew) {
    const cue = document.createElement("span");
    cue.className = "best-new";
    cue.textContent = "New best";
    cell.append(" ", cue);
  }
}

function render(
  stored: StoredBests,
  available: boolean,
  ruleset: string,
  set: readonly BestKind[] = [],
) {
  $("result-bests-unavailable").hidden = available;
  $("result-bests").classList.toggle("unavailable", !available);
  const bests = personalBests(stored, ruleset);
  $("result-record").textContent =
    `Matches played ${bests.played} · won ${bests.won}`;
  // Totals that may miss dropped matches never read as all-time (#779).
  $("result-bests-partial").hidden = !bests.partial;
  showBest(
    "best-time",
    bests.fastest && formatMatchTime(bests.fastest.tick),
    set.includes("fastest"),
  );
  showBest(
    "best-lost",
    bests.fewestLost?.you.lost.toLocaleString(),
    set.includes("fewestLost"),
  );
}

/**
 * Saves a finished match once and shows the bests of its ruleset. The result
 * card is refreshed every frame after a match ends, so later calls for the
 * same match change nothing; a restarted match is a new state object.
 *
 * A tutorial-origin match (`practice`) is never saved: its unlimited money and
 * passive opponent would make its time and losses meaningless next to an
 * ordinary skirmish. The card then shows the existing bests, unchanged.
 */
export function showPersonalBests(
  state: GameState,
  practice = view.practice,
): void {
  if (state === recordedFor) return;
  const record = recordOf(state);
  if (!record) return;
  recordedFor = state;
  $("result-bests-practice").hidden = !practice;
  if (practice) {
    const store = browserRecordStore(),
      loaded = loadRecords(store),
      stored = loadBests(store, loaded.records);
    render(stored.bests, loaded.available && stored.available, record.ruleset);
    celebrate(false);
    return;
  }
  const result = recordOnce(state, record, browserRecordStore());
  if (!result) return;
  const { first, beaten } = result.set;
  render(result.bests, result.saved, record.ruleset, [...first, ...beaten]);
  celebrate(result.saved && beaten.length > 0, result.before.partial);
}

export function bindPersonalBests(): void {
  $("clear-records").addEventListener("click", () => {
    const cleared = clearRecords(browserRecordStore());
    celebrate(false);
    render(
      seedBests([], false),
      cleared,
      recordedFor
        ? (recordOf(recordedFor)?.ruleset ?? rulesetId(recordedFor.map))
        : "",
    );
  });
}
