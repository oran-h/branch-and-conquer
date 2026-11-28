import { BATTLEFIELDS } from "@bac/content";
import type { Difficulty, GameMode } from "@bac/shared";
import type { BattleScene } from "../game/BattleScene";
import { view } from "../game/session";
import {
  browserSaveStore,
  canSave,
  clearSave,
  parseSavedGame,
  SAVE_KEY,
  type SaveStore,
  peekSavedGame,
  saveGame,
} from "../saved-game";
import { $ } from "./dom";
import { formatMatchTime } from "./match-summary";
import { closeDialogsOnEscape } from "./settings-dialog";
import { disarmRestart } from "./restart-confirmation";

/** Names the menu shows for a saved match's mode and difficulty (#572). */
const MODE_NAMES: Record<GameMode, string> = {
  skirmish: "Skirmish",
  survival: "Survival",
  naval: "Naval Warfare",
  laboratory: "Combat Laboratory",
};
const DIFFICULTY_NAMES: Record<Difficulty, string> = {
  normal: "Normal",
  hard: "Hard",
};

const SLOTS = [1, 2] as const;
type Slot = (typeof SLOTS)[number];
type SavedSummary = NonNullable<ReturnType<typeof peekSavedGame>>;
let loaded: { slot: Slot; contents: string } | null = null;

/** Keep existing browser saves in Slot 1 using their original key. */
function slotStore(slot: Slot): SaveStore | undefined {
  const store = browserSaveStore();
  if (!store || slot === 1) return store;
  const key = `${SAVE_KEY}-2`;
  return {
    getItem: () => store.getItem(key),
    setItem: (_, value) => store.setItem(key, value),
    removeItem: () => store.removeItem(key),
  };
}

function summary(saved: SavedSummary): string {
  const when = new Date(saved.savedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return [
    MODE_NAMES[saved.mode],
    saved.difficulty && DIFFICULTY_NAMES[saved.difficulty],
    BATTLEFIELDS[saved.battlefield].name,
    formatMatchTime(saved.tick),
    `saved ${when}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

const occupiedSlots = () => SLOTS.filter((slot) => readSlot(slot));
const continueSlots = () =>
  SLOTS.filter((slot) => peekSavedGame(slotStore(slot)));

export function refreshContinue(): void {
  const occupied = continueSlots();
  $("continue-note").textContent = "";
  $("continue-game").hidden = occupied.length === 0;
  $("continue-banner").hidden = occupied.length === 0;
  const saved =
    occupied.length === 1 ? peekSavedGame(slotStore(occupied[0]!)) : null;
  $("continue-summary").textContent = saved
    ? ` ${summary(saved)}`
    : occupied.length === 2
      ? " 2 saves"
      : "";
}

export function settleSavedGame(): void {
  if (!view.resumedFromSave) return;
  view.resumedFromSave = false;
  if (loaded && readSlot(loaded.slot) === loaded.contents)
    clearSave(slotStore(loaded.slot));
  loaded = null;
}

const SLOT_DIALOG = "save-slots-dialog";

export function saveSlotsDialog(): string {
  const options = SLOTS.map(
    (slot) =>
      `<button id="save-slot-${slot}" class="secondary-button" type="button"><strong>Slot ${slot}</strong> <span id="save-slot-summary-${slot}"></span></button>`,
  ).join("");
  return `<dialog id="${SLOT_DIALOG}" aria-labelledby="save-slots-title">
    <div class="section-heading"><h2 id="save-slots-title"></h2></div>
    <form method="dialog"><div class="save-slot-options">${options}</div>
    <p id="save-slots-note" role="status"></p>
    <button class="secondary-button">Cancel</button></form>
  </dialog>`;
}

const REPLACE_DIALOG = "replace-save-dialog";

export function replaceSaveDialog(): string {
  return `<dialog id="${REPLACE_DIALOG}" aria-labelledby="replace-save-title" aria-describedby="replace-save-note">
    <div class="section-heading"><h2 id="replace-save-title">Replace saved match?</h2></div>
    <p id="replace-save-note">Saving this match will replace the saved match on this device.</p>
    <form method="dialog">
      <button class="secondary-button" autofocus>Cancel</button>
      <button class="primary-button" id="replace-save-confirm" type="button">Replace and leave</button>
    </form>
  </dialog>`;
}

function readSlot(slot: Slot): string | null | undefined {
  try {
    return slotStore(slot)?.getItem(SAVE_KEY) ?? null;
  } catch {
    return undefined;
  }
}

/** Save and leave in the pause banner, and Continue on the main menu. */
export function bindSavedGame(battle: BattleScene, toMenu: () => void): void {
  const continueButton = $<HTMLButtonElement>("continue-game");
  const saveButton = $("pause-save");
  const dialog = $<HTMLDialogElement>(REPLACE_DIALOG);
  const note = $("replace-save-note");
  const picker = $<HTMLDialogElement>(SLOT_DIALOG);
  const pickerNote = $("save-slots-note");
  let choosing: "save" | "continue" = "save";
  let pending: {
    state: typeof view.state;
    slot: Slot;
    contents: string;
  } | null = null;
  closeDialogsOnEscape([REPLACE_DIALOG, SLOT_DIALOG]);
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    pending = null;
    if (view.started && view.paused) saveButton.focus();
  });

  continueButton.disabled = true;
  void battle.ready.then(() => {
    continueButton.disabled = false;
  });
  const continueFrom = (slot: Slot) => {
    const contents = readSlot(slot);
    const message = picker.open ? pickerNote : $("continue-note");
    if (contents === undefined) {
      message.textContent = "Saved games are not available in this browser.";
      return;
    }
    const result = parseSavedGame(contents);
    // A refused slot changes nothing: the title screen stays and the slot is
    // kept, so a fixed or restored browser profile can still use it.
    if (!result.ok) {
      message.textContent = result.reason;
      return;
    }
    $("continue-note").textContent = "";
    $("start-screen").hidden = true;
    battle.loadSaved(result.state);
    loaded = { slot, contents: contents! };
    if (picker.open) picker.close();
    disarmRestart();
  };
  const canSaveCurrent = () =>
    view.started && view.paused && canSave(view.state, view.practice);
  const saveAndLeave = (slot: Slot) => {
    // The previous slot stays until the new one is stored.
    if (saveGame(view.state, slotStore(slot))) {
      toMenu();
      return;
    }
    view.message =
      "Could not save: browser storage is full or unavailable, or this match cannot be restored. The match continues.";
  };

  const sameSave = (slot: Slot, contents: string | null | undefined) =>
    view.resumedFromSave &&
    loaded?.slot === slot &&
    loaded.contents === contents;

  const chooseSaveSlot = (slot: Slot) => {
    if (!canSaveCurrent()) return;
    const contents = readSlot(slot);
    if (picker.open) picker.close();
    if (contents && !sameSave(slot, contents)) {
      pending = { state: view.state, slot, contents };
      note.textContent = `Saving this match will replace Slot ${slot} on this device.`;
      dialog.showModal();
      return;
    }
    saveAndLeave(slot);
  };

  const openPicker = (action: typeof choosing) => {
    if (picker.open) return;
    choosing = action;
    $("save-slots-title").textContent =
      action === "save" ? "Choose a save slot" : "Continue a saved match";
    pickerNote.textContent = "";
    for (const slot of SLOTS) {
      const saved = peekSavedGame(slotStore(slot));
      const occupied = !!readSlot(slot);
      $(`save-slot-summary-${slot}`).textContent = saved
        ? summary(saved)
        : occupied
          ? "Unreadable save"
          : "Empty";
      $<HTMLButtonElement>(`save-slot-${slot}`).disabled =
        action === "continue" && !saved;
    }
    picker.showModal();
  };

  for (const slot of SLOTS) {
    $(`save-slot-${slot}`).addEventListener("click", () => {
      if (choosing === "save") chooseSaveSlot(slot);
      else continueFrom(slot);
    });
  }
  continueButton.addEventListener("click", () => {
    const occupied = continueSlots();
    if (occupied.length > 1) openPicker("continue");
    else continueFrom(occupied[0] ?? 1);
  });
  saveButton.addEventListener("click", () => {
    if (!canSaveCurrent() || dialog.open) return;
    if (loaded && sameSave(loaded.slot, readSlot(loaded.slot))) {
      chooseSaveSlot(loaded.slot);
    } else if (occupiedSlots().length) {
      openPicker("save");
    } else {
      chooseSaveSlot(1);
    }
  });
  $("replace-save-confirm").addEventListener("click", () => {
    if (!pending || pending.state !== view.state || !canSaveCurrent()) {
      dialog.close();
      return;
    }
    const { slot } = pending;
    const contents = readSlot(slot);
    if (contents && contents !== pending.contents) {
      pending.contents = contents;
      note.textContent =
        "The saved match changed. Confirm again to replace the current save.";
      return;
    }
    dialog.close();
    saveAndLeave(slot);
  });
  refreshContinue();
}
