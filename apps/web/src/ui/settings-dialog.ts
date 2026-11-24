import { enableAudio, setCategoryVolume, setVolume } from "../audio";
import { view } from "../game/session";
import {
  PAN_SPEEDS,
  TERRAIN_STYLES,
  onSettingsChange,
  settings,
  updateSettings,
  type PanSpeed,
  type Settings,
  type VolumeSetting,
  type TerrainStyle,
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

const TERRAIN_LABELS: Record<TerrainStyle, string> = {
  classic: "Classic",
  realistic: "Realistic",
};

export function settingsDialog(): string {
  const panOptions = PAN_SPEEDS.map(
    (speed) =>
      `<label class="setting-choice"><input type="radio" name="pan-speed" value="${speed}"/><span>${PAN_LABELS[speed]}</span></label>`,
  ).join("");
  const sliders = VOLUME_SLIDERS.map(
    ({ id, label }) =>
      `<div class="setting-row setting-volume"><span><label for="${id}">${label}</label> <output id="${id}-value" for="${id}"></output></span><input id="${id}" type="range" min="0" max="100" step="5"/></div>`,
  ).join("");
  const terrainOptions = TERRAIN_STYLES.map(
    (style) =>
      `<label class="setting-choice"><input type="radio" name="terrain-style" value="${style}"/><span>${TERRAIN_LABELS[style]}</span></label>`,
  ).join("");
  const teamMarkers = `<label class="setting-row"><span>High-contrast team markers</span><input id="setting-team-markers" type="checkbox" aria-describedby="team-marker-legend"/></label><p class="settings-note" id="team-marker-legend">Circle for your forces. Diamond for the opponent.</p>`;
  return `<dialog id="settings-dialog" aria-labelledby="settings-title"><form method="dialog"><div class="section-heading"><h2 id="settings-title">Settings</h2><button class="icon-button" aria-label="Close settings">×</button></div><p class="settings-note">Changes apply immediately and are remembered on this device.</p><label class="setting-row"><span>Sound</span><input id="setting-sound" type="checkbox"/></label>${sliders}<fieldset class="setting-row setting-pan"><legend>Camera pan speed</legend><div class="setting-choices">${panOptions}</div></fieldset><fieldset class="setting-row setting-pan"><legend>Terrain style</legend><div class="setting-choices">${terrainOptions}</div></fieldset>${gameSpeedSetting()}${teamMarkers}<button class="primary-button" value="done">Done <span>✓</span></button></form></dialog>`;
}

/** Opens a modal dialog, pausing the match until it closes. */
export function openPausingDialog(id: string): void {
  const dialog = $<HTMLDialogElement>(id);
  if (dialog.open) return;
  const pausedBefore = view.paused;
  view.paused = true;
  // The "close" event is queued as a separate task, so a key pressed right
  // after closing could be overwritten by it. Observing the `open` attribute
  // restores the pause state before any later input is handled.
  const observer = new MutationObserver(() => {
    if (dialog.open) return;
    observer.disconnect();
    view.paused = pausedBefore;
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
  const teamMarkers = $<HTMLInputElement>("setting-team-markers");
  teamMarkers.addEventListener("change", () =>
    updateSettings({ teamMarkers: teamMarkers.checked }),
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
  for (const input of document.querySelectorAll<HTMLInputElement>(
    'input[name="terrain-style"]',
  ))
    input.addEventListener("change", () => {
      if (input.checked)
        updateSettings({ terrainStyle: input.value as TerrainStyle });
    });
  $("terrain-style").addEventListener("click", () =>
    updateSettings({
      terrainStyle:
        settings().terrainStyle === "classic" ? "realistic" : "classic",
    }),
  );
  $("audio").addEventListener("click", () =>
    updateSettings({ sound: !settings().sound }),
  );

  onSettingsChange((current) => {
    enableAudio(current.sound);
    sound.checked = current.sound;
    teamMarkers.checked = current.teamMarkers;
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
    for (const input of document.querySelectorAll<HTMLInputElement>(
      'input[name="terrain-style"]',
    ))
      input.checked = input.value === current.terrainStyle;
    const terrainButton = $("terrain-style");
    terrainButton.setAttribute(
      "aria-pressed",
      String(current.terrainStyle === "realistic"),
    );
    terrainButton.textContent = `Terrain: ${TERRAIN_LABELS[current.terrainStyle]}`;
    terrainButton.title =
      current.terrainStyle === "realistic"
        ? "Realistic terrain (click for Classic)"
        : "Classic terrain (click for Realistic)";
    const button = $("audio");
    button.setAttribute("aria-pressed", String(current.sound));
    button.textContent = current.sound ? "♪" : "♩";
    button.title = current.sound ? "Sound on" : "Sound off";
  });
}
