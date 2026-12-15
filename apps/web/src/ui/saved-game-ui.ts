import { BATTLEFIELDS } from "@bac/content";
import type { Difficulty, GameMode } from "@bac/shared";
import type { BattleScene } from "../game/BattleScene";
import { view } from "../game/session";
import { exportControlGroups } from "../input/control-groups";
import {
  browserSaveStore,
  canSave,
  clearSave,
  deleteSavedGame,
  parseSavedGame,
  SAVE_KEY,
  SAVE_SLOTS as SLOTS,
  saveSlotKey,
  saveSlotStore as slotStore,
  type SaveSlot as Slot,
  peekSavedGame,
  saveGame,
} from "../saved-game";
import { loadedSaveUnchanged, saveCheckpoint } from "../save-checkpoint";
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
  sandbox: "Sandbox",
};
const DIFFICULTY_NAMES: Record<Difficulty, string> = {
  easy: "Easy",
  normal: "Normal",
  hard: "Hard",
};

type SavedSummary = NonNullable<ReturnType<typeof peekSavedGame>>;
let loaded: { slot: Slot; contents: string } | null = null;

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
  // Any stored slot, readable or not, can be deleted from the menu (#721).
  const stored = occupiedSlots().length > 0;
  $("manage-saves").hidden = !stored;
  $("continue-banner").hidden = !stored;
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
  // Clears the slot only while it holds what was loaded: a checkpoint saved
  // over it during the match is kept (#722).
  if (loaded && loadedSaveUnchanged(loaded, slotStore(loaded.slot)))
    clearSave(slotStore(loaded.slot));
  loaded = null;
}

const SLOT_DIALOG = "save-slots-dialog";

export function saveSlotsDialog(): string {
  const options = SLOTS.map(
    (slot) =>
      `<div class="save-slot-row"><button id="save-slot-${slot}" class="secondary-button" type="button"><strong>Slot ${slot}</strong> <span id="save-slot-summary-${slot}"></span></button><button id="delete-save-slot-${slot}" class="secondary-button save-slot-delete" type="button" aria-label="Delete Slot ${slot}" hidden>Delete</button></div>`,
  ).join("");
  return `<dialog id="${SLOT_DIALOG}" aria-labelledby="save-slots-title">
    <div class="section-heading"><h2 id="save-slots-title"></h2></div>
    <form method="dialog"><div class="save-slot-options">${options}</div>
    <p id="save-slots-note" role="status"></p>
    <button id="save-slots-cancel" class="secondary-button" type="button">Cancel</button></form>
  </dialog>`;
}

/** The replace and delete confirmations share one presentation. */
function confirmationDialog(
  name: string,
  title: string,
  note: string,
  confirm: string,
): string {
  return `<dialog id="${name}-dialog" aria-labelledby="${name}-title" aria-describedby="${name}-note">
    <div class="section-heading"><h2 id="${name}-title">${title}</h2></div>
    <p id="${name}-note">${note}</p>
    <form method="dialog">
      <button class="secondary-button" autofocus>Cancel</button>
      <button class="primary-button" id="${name}-confirm" type="button">${confirm}</button>
    </form>
  </dialog>`;
}

const REPLACE_DIALOG = "replace-save-dialog";

export function replaceSaveDialog(): string {
  return confirmationDialog(
    "replace-save",
    "Replace saved match?",
    "Saving this match will replace the saved match on this device.",
    "Replace and leave",
  );
}

const DELETE_DIALOG = "delete-save-dialog";

export function deleteSaveDialog(): string {
  return confirmationDialog("delete-save", "Delete saved match?", "", "Delete");
}

/** What the delete confirmation says about a slot's current text. */
function deleteQuestion(slot: Slot, contents: string): string {
  const saved = peekSavedGame({
    getItem: () => contents,
    setItem: () => {},
    removeItem: () => {},
  });
  return saved
    ? `Delete Slot ${slot} — ${summary(saved)}? This can't be undone.`
    : `Delete Slot ${slot}? Its saved match can't be read. This can't be undone.`;
}

function readSlot(slot: Slot): string | null | undefined {
  try {
    return slotStore(slot)?.getItem(SAVE_KEY) ?? null;
  } catch {
    return undefined;
  }
}

/** Save and Save and leave in the pause banner, and Continue on the main menu. */
export function bindSavedGame(battle: BattleScene, toMenu: () => void): void {
  const continueButton = $<HTMLButtonElement>("continue-game");
  const manageButton = $("manage-saves");
  const saveButton = $("pause-save");
  // Save (#722) stores a checkpoint and keeps the player in the paused match.
  const checkpointButton = $("pause-checkpoint");
  let leaving = true;
  let saveOrigin: HTMLElement = saveButton;
  /** This match's last checkpoint: saving over it again needs no warning. */
  let checkpoint: {
    state: typeof view.state;
    slot: Slot;
    contents: string;
  } | null = null;
  const dialog = $<HTMLDialogElement>(REPLACE_DIALOG);
  const note = $("replace-save-note");
  const picker = $<HTMLDialogElement>(SLOT_DIALOG);
  const pickerNote = $("save-slots-note");
  let choosing: "save" | "continue" = "save";
  let pending: {
    state: typeof view.state;
    slot: Slot;
    contents: string;
    leave: boolean;
  } | null = null;
  closeDialogsOnEscape([REPLACE_DIALOG, SLOT_DIALOG, DELETE_DIALOG]);
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    pending = null;
    if (view.started && view.paused) saveOrigin.focus();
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
    battle.loadSaved(result.state, result.saved.controlGroups);
    loaded = { slot, contents: contents! };
    if (picker.open) picker.close();
    disarmRestart();
  };
  const canSaveCurrent = () =>
    view.started && view.paused && canSave(view.state, view.practice);
  const saveAndLeave = (slot: Slot) => {
    // The previous slot stays until the new one is stored.
    if (
      saveGame(view.state, slotStore(slot), Date.now(), exportControlGroups())
    ) {
      toMenu();
      return;
    }
    view.message =
      "Could not save: browser storage is full or unavailable, or this match cannot be restored. The match continues.";
  };

  const saveAndStay = (slot: Slot) => {
    const result = saveCheckpoint(
      view.state,
      view.practice,
      slotStore(slot),
      Date.now(),
      exportControlGroups(),
    );
    if (result.ok) {
      checkpoint = { state: view.state, slot, contents: result.contents };
      view.message = `Saved to Slot ${slot} at ${formatMatchTime(result.tick)}.`;
    } else {
      view.message = `Could not save to Slot ${slot}: browser storage is full or unavailable, or this match cannot be restored. Your previous save is unchanged.`;
    }
    checkpointButton.focus();
  };
  const finishSave = (slot: Slot, leave: boolean) =>
    leave ? saveAndLeave(slot) : saveAndStay(slot);

  const sameSave = (slot: Slot, contents: string | null | undefined) =>
    (view.resumedFromSave &&
      loaded?.slot === slot &&
      loaded.contents === contents) ||
    (checkpoint?.state === view.state &&
      checkpoint.slot === slot &&
      checkpoint.contents === contents);

  const chooseSaveSlot = (slot: Slot) => {
    if (!canSaveCurrent()) return;
    const contents = readSlot(slot);
    if (picker.open) picker.close();
    if (contents && !sameSave(slot, contents)) {
      pending = { state: view.state, slot, contents, leave: leaving };
      note.textContent = leaving
        ? `Saving this match will replace Slot ${slot} on this device.`
        : `Saving this match will replace Slot ${slot} on this device. You stay in this paused match.`;
      $("replace-save-confirm").textContent = leaving
        ? "Replace and leave"
        : "Replace and save";
      dialog.showModal();
      return;
    }
    finishSave(slot, leaving);
  };

  const showSlots = () => {
    for (const slot of SLOTS) {
      const saved = peekSavedGame(slotStore(slot));
      const occupied = !!readSlot(slot);
      $(`save-slot-summary-${slot}`).textContent = saved
        ? summary(saved)
        : occupied
          ? "Unreadable save"
          : "Empty";
      $<HTMLButtonElement>(`save-slot-${slot}`).disabled =
        choosing === "continue" && !saved;
      // Deleting is a main menu action, not part of saving a match (#721).
      $(`delete-save-slot-${slot}`).hidden = choosing === "save" || !occupied;
    }
  };

  let pickerOpener: HTMLElement | null = null;
  const openPicker = (
    action: typeof choosing,
    title = action === "save" ? "Choose a save slot" : "Continue a saved match",
  ) => {
    if (picker.open) return;
    choosing = action;
    pickerOpener =
      action === "continue" ? (document.activeElement as HTMLElement) : null;
    $("save-slots-title").textContent = title;
    pickerNote.textContent = "";
    showSlots();
    picker.showModal();
  };
  // The dialog's own focus return goes to the control that opened it. A menu
  // control hidden by a delete cannot take it, so the start button does.
  // Done right after closing, not on the "close" event, which a busy page
  // can deliver seconds later (#721).
  const pickerClosed = () => {
    const opener = pickerOpener;
    pickerOpener = null;
    if (opener?.hidden && !$("start-screen").hidden) $("start").focus();
  };
  $("save-slots-cancel").addEventListener("click", () => {
    picker.close();
    pickerClosed();
  });
  // Runs after closeDialogsOnEscape has closed the picker.
  picker.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !picker.open) pickerClosed();
  });

  const deleteDialog = $<HTMLDialogElement>(DELETE_DIALOG);
  const deleteNote = $("delete-save-note");
  const deleteConfirm = $<HTMLButtonElement>("delete-save-confirm");
  let deleting: { slot: Slot; contents: string } | null = null;
  const askDelete = (slot: Slot, contents: string, changed = false) => {
    deleteNote.textContent =
      (changed ? `Slot ${slot} changed. ` : "") +
      deleteQuestion(slot, contents);
    deleteConfirm.textContent = `Delete Slot ${slot}`;
  };
  const unavailable = (slot: Slot) =>
    `Could not delete Slot ${slot}: browser storage is unavailable. Your saves are unchanged.`;
  const slotGone = (slot: Slot) => {
    pickerNote.textContent = `Slot ${slot} is already empty.`;
    showSlots();
    refreshContinue();
  };
  const openDelete = (slot: Slot) => {
    const contents = readSlot(slot);
    pickerNote.textContent = "";
    if (contents === undefined) {
      pickerNote.textContent = unavailable(slot);
      return;
    }
    if (!contents) {
      slotGone(slot);
      $("save-slots-cancel").focus();
      return;
    }
    deleting = { slot, contents };
    askDelete(slot, contents);
    deleteDialog.showModal();
  };
  deleteConfirm.addEventListener("click", () => {
    if (!deleting || !deleteDialog.open) {
      deleteDialog.close();
      return;
    }
    const { slot } = deleting;
    const result = deleteSavedGame(deleting.contents, slotStore(slot));
    if (result === "changed") {
      const contents = readSlot(slot);
      if (contents) {
        // Ask again about what the slot holds now, never delete it unseen.
        deleting.contents = contents;
        askDelete(slot, contents, true);
        deleteDialog.querySelector<HTMLButtonElement>("[autofocus]")!.focus();
        return;
      }
      if (contents === null) slotGone(slot);
      else pickerNote.textContent = unavailable(slot);
    } else if (result === "unavailable") {
      pickerNote.textContent = unavailable(slot);
    } else {
      pickerNote.textContent = `Slot ${slot} deleted.`;
      showSlots();
      refreshContinue();
    }
    deleting = null;
    deleteDialog.close();
    // Closing returns focus to the Delete button; once its save is gone it
    // is hidden, so Cancel takes focus instead.
    const opener = $(`delete-save-slot-${slot}`);
    (opener.hidden ? $("save-slots-cancel") : opener).focus();
  });

  for (const slot of SLOTS) {
    $(`save-slot-${slot}`).addEventListener("click", () => {
      if (choosing === "save") chooseSaveSlot(slot);
      else continueFrom(slot);
    });
    $(`delete-save-slot-${slot}`).addEventListener("click", () =>
      openDelete(slot),
    );
  }
  continueButton.addEventListener("click", () => {
    const occupied = continueSlots();
    if (occupied.length > 1) openPicker("continue");
    else continueFrom(occupied[0] ?? 1);
  });
  manageButton.addEventListener("click", () =>
    openPicker("continue", "Saved matches"),
  );
  saveButton.addEventListener("click", () => {
    startSave(true, saveButton);
  });
  checkpointButton.addEventListener("click", () =>
    startSave(false, checkpointButton),
  );
  const startSave = (leave: boolean, origin: HTMLElement) => {
    if (!canSaveCurrent() || dialog.open) return;
    leaving = leave;
    saveOrigin = origin;
    const own =
      checkpoint?.state === view.state ? checkpoint.slot : loaded?.slot;
    if (own && sameSave(own, readSlot(own))) {
      chooseSaveSlot(own);
    } else if (occupiedSlots().length) {
      if (leave) openPicker("save");
      else {
        openPicker("save", "Save this match");
        pickerNote.textContent = "You stay in this paused match.";
      }
    } else {
      chooseSaveSlot(1);
    }
  };
  $("replace-save-confirm").addEventListener("click", () => {
    if (!pending || pending.state !== view.state || !canSaveCurrent()) {
      dialog.close();
      return;
    }
    const { slot, leave } = pending;
    const contents = readSlot(slot);
    if (contents && contents !== pending.contents) {
      pending.contents = contents;
      note.textContent =
        "The saved match changed. Confirm again to replace the current save.";
      return;
    }
    dialog.close();
    finishSave(slot, leave);
  });
  window.addEventListener("storage", (event) => {
    if (event.storageArea !== browserSaveStore()) return;
    if (
      event.key !== null &&
      !SLOTS.some((slot) => saveSlotKey(slot) === event.key)
    )
      return;

    const focused = document.activeElement;
    refreshContinue();
    if (picker.open) {
      showSlots();
      if (
        focused instanceof HTMLButtonElement &&
        picker.contains(focused) &&
        (focused.hidden || focused.disabled)
      )
        $("save-slots-cancel").focus();
    } else if (
      (focused === continueButton && continueButton.hidden) ||
      (focused === manageButton && manageButton.hidden)
    ) {
      $(manageButton.hidden ? "start" : "manage-saves").focus();
    }
  });
  refreshContinue();
}
