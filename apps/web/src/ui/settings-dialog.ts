import { enableAudio, setCategoryVolume, setVolume } from "../audio";
import { view } from "../game/session";
import { activatedByPointer } from "../input/focused-control";
import {
  PAN_SPEEDS,
  onSettingsChange,
  settings,
  updateSettings,
  type PanSpeed,
  type Settings,
  type VolumeSetting,
} from "../settings";
import { $ } from "./dom";
import { bindGameSpeed, gameSpeedSetting } from "./game-speed";

const PAN_LABELS: Record<PanSpeed, string> = {
  slow: "Slow",
  normal: "Normal",
  fast: "Fast",
};

/** One slider per volume setting; the master volume scales the other three. */
const VOLUME_SLIDERS: readonly {
  setting: VolumeSetting;
  id: string;
  label: string;
  apply: (percent: number) => void;
}[] = [
  {
    setting: "volume",
    id: "setting-volume",
    label: "Master volume",
    apply: setVolume,
  },
  {
    setting: "musicVolume",
    id: "setting-music-volume",
    label: "Music",
    apply: (percent) => setCategoryVolume("music", percent),
  },
  {
    setting: "combatVolume",
    id: "setting-combat-volume",
    label: "Combat sounds",
    apply: (percent) => setCategoryVolume("combat", percent),
  },
  {
    setting: "interfaceVolume",
    id: "setting-interface-volume",
    label: "Interface sounds",
    apply: (percent) => setCategoryVolume("interface", percent),
  },
];

export function settingsDialog(): string {
  const panOptions = PAN_SPEEDS.map(
    (speed) =>
      `<label class="setting-choice"><input type="radio" name="pan-speed" value="${speed}"/><span>${PAN_LABELS[speed]}</span></label>`,
  ).join("");
  const sliders = VOLUME_SLIDERS.map(
    ({ id, label }) =>
      `<div class="setting-row setting-volume"><span><label for="${id}">${label}</label> <output id="${id}-value" for="${id}"></output></span><input id="${id}" type="range" min="0" max="100" step="5"/></div>`,
  ).join("");
  const edgeScroll = `<label class="setting-row"><span>Edge scrolling</span><input id="setting-edge-scroll" type="checkbox"/></label>`;
  const teamMarkers = `<label class="setting-row"><span>High-contrast team markers</span><input id="setting-team-markers" type="checkbox" aria-describedby="team-marker-legend"/></label><p class="settings-note" id="team-marker-legend">Circle for your forces. Diamond for the opponent.</p>`;
  const attackRangeRings = `<label class="setting-row"><span>Show attack range rings</span><input id="setting-attack-range-rings" type="checkbox" aria-describedby="attack-range-rings-legend"/></label><p class="settings-note" id="attack-range-rings-legend">For selected units and the observed enemy under the pointer.</p>`;
  const nextSteps = `<label class="setting-row"><span>Show next steps in skirmish</span><input id="setting-next-steps" type="checkbox" aria-describedby="next-steps-legend"/></label><p class="settings-note" id="next-steps-legend">A short checklist of what to do next in a match.</p>`;
  return `<dialog id="settings-dialog" aria-labelledby="settings-title"><form method="dialog"><div class="section-heading"><h2 id="settings-title">Settings</h2><button class="icon-button" aria-label="Close settings">×</button></div><p class="settings-note">Changes apply immediately and are remembered on this device.</p><div class="settings-columns"><section class="settings-group" aria-labelledby="settings-audio-title"><h3 id="settings-audio-title">Audio</h3><label class="setting-row"><span>Sound</span><input id="setting-sound" type="checkbox"/></label>${sliders}</section><section class="settings-group" aria-labelledby="settings-controls-title"><h3 id="settings-controls-title">Controls &amp; display</h3><fieldset class="setting-row setting-pan"><legend>Camera pan speed</legend><div class="setting-choices">${panOptions}</div></fieldset>${edgeScroll}${gameSpeedSetting()}${teamMarkers}${attackRangeRings}${nextSteps}</section></div><button class="primary-button" value="done">Done <span>✓</span></button></form></dialog>`;
}

/** Opens a modal dialog, pausing the match until it closes. */
export function openPausingDialog(
  id: string,
  returnFocusTo?: HTMLElement,
): void {
  const dialog = $<HTMLDialogElement>(id);
  if (dialog.open) return;
  const pausedBefore = view.paused;
  view.paused = true;
  // Closing a modal dialog returns focus to the control that opened it. If
  // that control was clicked with the mouse, the next Space would activate it
  // again (reopening this dialog) instead of pausing (#563), so release it.
  // An opener reached with the keyboard keeps focus, as before (#74).
  const opener = document.activeElement;
  const releaseOpener = activatedByPointer(opener);
  // The "close" event is queued as a separate task, so a key pressed right
  // after closing could be overwritten by it. Observing the `open` attribute
  // restores the pause state before any later input is handled.
  const observer = new MutationObserver(() => {
    if (dialog.open) return;
    observer.disconnect();
    view.paused = pausedBefore;
    if (returnFocusTo?.checkVisibility()) {
      returnFocusTo.focus();
    } else if (releaseOpener && document.activeElement === opener) {
      (opener as HTMLElement).blur();
    }
  });
  observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
  dialog.showModal();
}

/**
 * The battlefield captures Escape (clear selection), which suppresses the
 * browser's own "Escape closes the dialog". Close modal dialogs explicitly.
 */
export function closeDialogsOnEscape(ids: string[]): void {
  for (const id of ids) {
    const dialog = $<HTMLDialogElement>(id);
    dialog.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !dialog.open) return;
      dialog.close();
      // The dialog consumed this Escape: keep it from also reaching the
      // battlefield's window listener (clear selection, cancel targeting).
      event.stopPropagation();
    });
  }
}

/** Connects the settings dialog and sound button to the stored settings. */
export function bindSettings(): void {
  closeDialogsOnEscape(["settings-dialog", "help-dialog", "almanac-dialog"]);
  const sound = $<HTMLInputElement>("setting-sound");
  const edgeScroll = $<HTMLInputElement>("setting-edge-scroll");

  const teamMarkers = $<HTMLInputElement>("setting-team-markers");
  const rangeRingsToggle = $<HTMLInputElement>("setting-attack-range-rings");
  const nextStepsToggle = $<HTMLInputElement>("setting-next-steps");
  nextStepsToggle.addEventListener("change", () =>
    updateSettings({ showNextSteps: nextStepsToggle.checked }),
  );
  edgeScroll.addEventListener("change", () =>
    updateSettings({ edgeScroll: edgeScroll.checked }),
  );
  teamMarkers.addEventListener("change", () =>
    updateSettings({ teamMarkers: teamMarkers.checked }),
  );
  rangeRingsToggle.addEventListener("change", () =>
    updateSettings({ showAttackRangeRings: rangeRingsToggle.checked }),
  );
  sound.addEventListener("change", () =>
    updateSettings({ sound: sound.checked }),
  );
  for (const { setting, id } of VOLUME_SLIDERS) {
    const slider = $<HTMLInputElement>(id);
    slider.addEventListener("input", () =>
      updateSettings({ [setting]: Number(slider.value) } as Partial<Settings>),
    );
  }
  for (const input of document.querySelectorAll<HTMLInputElement>(
    'input[name="pan-speed"]',
  ))
    input.addEventListener("change", () => {
      if (input.checked) updateSettings({ panSpeed: input.value as PanSpeed });
    });
  bindGameSpeed((gameSpeed) => updateSettings({ gameSpeed }));
  $("audio").addEventListener("click", () =>
    updateSettings({ sound: !settings().sound }),
  );

  onSettingsChange((current) => {
    enableAudio(current.sound);
    sound.checked = current.sound;
    edgeScroll.checked = current.edgeScroll;
    teamMarkers.checked = current.teamMarkers;
    rangeRingsToggle.checked = current.showAttackRangeRings;
    nextStepsToggle.checked = current.showNextSteps;
    for (const { setting, id, apply } of VOLUME_SLIDERS) {
      apply(current[setting]);
      const slider = $<HTMLInputElement>(id);
      slider.value = String(current[setting]);
      slider.disabled = !current.sound;
      $(`${id}-value`).textContent = `${current[setting]}%`;
    }
    for (const input of document.querySelectorAll<HTMLInputElement>(
      'input[name="pan-speed"]',
    ))
      input.checked = input.value === current.panSpeed;
    const button = $("audio");
    button.setAttribute("aria-pressed", String(current.sound));
    button.textContent = current.sound ? "♪" : "♩";
    button.title = current.sound ? "Sound on" : "Sound off";
  });
}
