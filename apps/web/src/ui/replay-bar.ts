import type { BattleScene } from "../game/BattleScene";
import { togglePause, view } from "../game/session";
import { REPLAY_SPEEDS } from "../replay/playback";
import { matchRecorder } from "../replay/record";
import { $ } from "./dom";
import { keyShortcuts } from "./key-hint";
import { formatMatchTime } from "./match-summary";
import { showResult } from "./result-screen";

/** Whether the slider is being dragged, so the clock does not fight the hand. */
let dragging = false;

/** Describe the slider's selected time, including a drag preview or pending seek. */
function updateSeekValueText(seek: HTMLInputElement, length: number): void {
  const text = `${formatMatchTime(Number(seek.value))} of ${formatMatchTime(length)}`;
  if (seek.getAttribute("aria-valuetext") !== text)
    seek.setAttribute("aria-valuetext", text);
}

/** The replay controls, shown over the battlefield while a replay plays. */
export function replayBar(): string {
  const speeds = REPLAY_SPEEDS.map(
    (speed) =>
      `<button type="button" class="small-button" data-replay-speed="${speed}" aria-pressed="${speed === 1}">${speed}×</button>`,
  ).join("");
  return `<section id="replay-bar" class="replay-bar" aria-label="Match replay" hidden>
    <span class="eyebrow">REPLAY</span>
    <button id="replay-toggle" type="button" class="small-button"${keyShortcuts("Space")}>Pause <kbd>SPACE</kbd></button>
    <input id="replay-seek" type="range" min="0" max="1" step="1" value="0" aria-label="Replay position" />
    <span id="replay-time" class="replay-time" aria-hidden="true">00:00 / 00:00</span>
    <span class="replay-speeds" role="group" aria-label="Replay speed">${speeds}</span>
    <button id="replay-close" type="button" class="small-button" title="Back to results (Escape)">Back to results</button>
    <span id="replay-status" class="replay-status" role="status" aria-live="polite"></span>
  </section>`;
}

/** Adds the "Watch replay" button to the result card and wires the controls. */
export function bindReplay(battle: BattleScene): void {
  const watch = document.createElement("button");
  watch.id = "watch-replay";
  watch.type = "button";
  watch.className = "secondary-button result-menu";
  watch.textContent = "Watch replay";
  watch.hidden = true;
  $("result-menu").before(watch);
  const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
  const seek = $<HTMLInputElement>("replay-seek");

  watch.addEventListener("click", () => {
    if (!battle.startReplay()) return;
    $("result-screen").hidden = true;
    sidebar.inert = true;
    // Show the controls before moving focus to them: a hidden element
    // cannot take focus.
    updateReplayUi();
    $("replay-toggle").focus();
  });
  const close = () => {
    if (!view.replay) return;
    battle.stopReplay();
    sidebar.inert = false;
    // Show the result card and its button now, then give the button focus.
    showResult(view.state);
    updateReplayUi();
    watch.focus();
  };
  $("replay-close").addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (
      event.key !== "Escape" ||
      !view.replay ||
      document.querySelector("dialog[open]")
    )
      return;
    event.preventDefault();
    close();
  });
  $("replay-toggle").addEventListener("click", togglePause);
  for (const button of document.querySelectorAll<HTMLElement>(
    "[data-replay-speed]",
  ))
    button.addEventListener("click", () => {
      if (view.replay)
        view.replay.speed = Number(
          button.dataset.replaySpeed,
        ) as (typeof REPLAY_SPEEDS)[number];
    });
  // The slider only moves the replay when released, so dragging it does not
  // start a jump for every value it passes.
  seek.addEventListener("pointerdown", () => (dragging = true));
  seek.addEventListener("input", () => {
    updateSeekValueText(seek, view.replay?.length ?? 0);
    $("replay-time").textContent =
      `${formatMatchTime(Number(seek.value))} / ${formatMatchTime(view.replay?.length ?? 0)}`;
  });
  seek.addEventListener("change", () => {
    dragging = false;
    battle.seekReplay(Number(seek.value));
  });
  seek.addEventListener("pointerup", () => (dragging = false));
  seek.addEventListener("blur", () => (dragging = false));
}

/** Keeps the result-card button and the replay bar in step with the match. */
export function updateReplayUi(): void {
  const replay = view.replay;
  $("watch-replay").hidden = !!replay || !matchRecorder.record();
  const bar = $("replay-bar");
  bar.hidden = !replay;
  if (!replay) return;
  const seek = $<HTMLInputElement>("replay-seek");
  if (seek.max !== String(replay.length)) seek.max = String(replay.length);
  // The slider follows playback, also while it keeps keyboard focus; only a
  // drag in progress holds it where the hand put it.
  if (!dragging) seek.value = String(replay.seekTarget ?? replay.tick);
  updateSeekValueText(seek, replay.length);
  if (!dragging)
    $("replay-time").textContent =
      `${formatMatchTime(replay.tick)} / ${formatMatchTime(replay.length)}`;
  $("replay-toggle").innerHTML =
    `${replay.paused ? "Play" : "Pause"} <kbd>SPACE</kbd>`;
  for (const button of document.querySelectorAll<HTMLElement>(
    "[data-replay-speed]",
  ))
    button.setAttribute(
      "aria-pressed",
      String(Number(button.dataset.replaySpeed) === replay.speed),
    );
  const status = $("replay-status");
  const text = replay.problem
    ? `${replay.problem} The replay was stopped.`
    : replay.seeking
      ? `Jumping to ${formatMatchTime(replay.seekTarget ?? 0)}…`
      : replay.ended
        ? "End of the match. This replay matches the recorded match."
        : "";
  if (status.textContent !== text) status.textContent = text;
  status.dataset.problem = String(!!replay.problem);
}
