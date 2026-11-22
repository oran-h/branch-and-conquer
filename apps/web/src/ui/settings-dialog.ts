import { enableAudio, setVolume } from "../audio";
import { view } from "../game/session";
import {
  PAN_SPEEDS,
  TERRAIN_STYLES,
  onSettingsChange,
  settings,
  updateSettings,
  type PanSpeed,
  type TerrainStyle,
} from "../settings";
import { $ } from "./dom";
import { bindGameSpeed, gameSpeedSetting } from "./game-speed";

const PAN_LABELS: Record<PanSpeed, string> = {
  slow: "Slow",
  normal: "Normal",
  fast: "Fast",
};

const TERRAIN_LABELS: Record<TerrainStyle, string> = {
  classic: "Classic",
  realistic: "Realistic",
};

export function settingsDialog(): string {
  const panOptions = PAN_SPEEDS.map(
    (speed) =>
      `<label class="setting-choice"><input type="radio" name="pan-speed" value="${speed}"/><span>${PAN_LABELS[speed]}</span></label>`,
  ).join("");
  const terrainOptions = TERRAIN_STYLES.map(
    (style) =>
      `<label class="setting-choice"><input type="radio" name="terrain-style" value="${style}"/><span>${TERRAIN_LABELS[style]}</span></label>`,
  ).join("");
  const teamMarkers = `<label class="setting-row"><span>High-contrast team markers</span><input id="setting-team-markers" type="checkbox" aria-describedby="team-marker-legend"/></label><p class="settings-note" id="team-marker-legend">Circle for your forces. Diamond for the opponent.</p>`;
  const attackRangeRings = `<label class="setting-row"><span>Show attack range rings</span><input id="setting-attack-range-rings" type="checkbox" aria-describedby="attack-range-rings-legend"/></label><p class="settings-note" id="attack-range-rings-legend">For selected units and the observed enemy under the pointer.</p>`;
  return `<dialog id="settings-dialog" aria-labelledby="settings-title"><form method="dialog"><div class="section-heading"><h2 id="settings-title">Settings</h2><button class="icon-button" aria-label="Close settings">×</button></div><p class="settings-note">Changes apply immediately and are remembered on this device.</p><label class="setting-row"><span>Sound effects</span><input id="setting-sound" type="checkbox"/></label><div class="setting-row setting-volume"><span><label for="setting-volume">Volume</label> <output id="setting-volume-value" for="setting-volume"></output></span><input id="setting-volume" type="range" min="0" max="100" step="5"/></div><fieldset class="setting-row setting-pan"><legend>Camera pan speed</legend><div class="setting-choices">${panOptions}</div></fieldset><fieldset class="setting-row setting-pan"><legend>Terrain style</legend><div class="setting-choices">${terrainOptions}</div></fieldset>${gameSpeedSetting()}${teamMarkers}${attackRangeRings}<button class="primary-button" value="done">Done <span>✓</span></button></form></dialog>`;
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
  const volume = $<HTMLInputElement>("setting-volume");
  const teamMarkers = $<HTMLInputElement>("setting-team-markers");
  const rangeRingsToggle = $<HTMLInputElement>("setting-attack-range-rings");
  teamMarkers.addEventListener("change", () =>
    updateSettings({ teamMarkers: teamMarkers.checked }),
  );
  rangeRingsToggle.addEventListener("change", () =>
    updateSettings({ showAttackRangeRings: rangeRingsToggle.checked }),
  );
  sound.addEventListener("change", () =>
    updateSettings({ sound: sound.checked }),
  );
  volume.addEventListener("input", () =>
    updateSettings({ volume: Number(volume.value) }),
  );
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
    setVolume(current.volume);
    sound.checked = current.sound;
    teamMarkers.checked = current.teamMarkers;
    rangeRingsToggle.checked = current.showAttackRangeRings;
    volume.value = String(current.volume);
    volume.disabled = !current.sound;
    $("setting-volume-value").textContent = `${current.volume}%`;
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
