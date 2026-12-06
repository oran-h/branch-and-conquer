import { BATTLEFIELDS } from "@bac/content";
import type { GameState } from "@bac/shared";
import type { BattleScene } from "../game/BattleScene";
import { view } from "../game/session";
import { exportControlGroups } from "../input/control-groups";
import { browserSaveStore, canSave, peekSavedGame } from "../saved-game";
import {
  RECOVERY_KEY,
  RecoveryCheckpoint,
  acquireRecovery,
  recoverableCheckpoint,
  recoverySaveStore,
} from "../recovery/checkpoint";
import { crashGuard } from "../crash/crash-guard";
import { $ } from "./dom";
import { formatMatchTime } from "./match-summary";
import { closeDialogsOnEscape, openPausingDialog } from "./settings-dialog";

export function recoveryMenu(): string {
  return `<div id="recovery-banner" class="continue-banner" hidden>
    <div class="recovery-actions">
      <button id="recover-match" type="button" class="secondary-button" disabled>Recover previous match</button>
      <button id="dismiss-recovery" type="button" class="secondary-button" disabled>Dismiss</button>
    </div>
    <small id="recovery-summary"></small>
  </div>
  <p id="recovery-note" class="continue-note" role="status" aria-live="polite"></p>`;
}

export function recoveryDialog(): string {
  return `<dialog id="replace-recovery-dialog" aria-labelledby="replace-recovery-title" aria-describedby="replace-recovery-note">
    <h2 id="replace-recovery-title">Replace recovery checkpoint?</h2>
    <p id="replace-recovery-note"></p>
    <form method="dialog">
      <button class="secondary-button" value="keep" autofocus>Keep previous checkpoint</button>
      <button class="primary-button" value="replace">Enable recovery for this match</button>
    </form>
  </dialog>`;
}

let saveNowHandler: (() => boolean) | null = null;

/**
 * Saves the live match as the recovery checkpoint right now (#799). Returns
 * false when recovery is not active for it (practice, replay, another tab
 * owns it) or the write failed; the previous checkpoint is then unchanged.
 */
export function saveRecoveryNow(): boolean {
  return saveNowHandler?.() ?? false;
}

function summary(text: string | null): string {
  const saved = peekSavedGame(recoverySaveStore(text));
  return saved
    ? `${BATTLEFIELDS[saved.battlefield].name} · ${formatMatchTime(saved.tick)}`
    : "Checkpoint could not be read. Try recovery for details, or dismiss it.";
}

/** What other screens (the crash dialog, #793) may do with recovery. */
export interface RecoveryControls {
  /** Loads the checkpoint; resolves to null on success, else the reason. */
  recover(): Promise<string | null>;
  /**
   * A short description of the stored checkpoint when it would load, or
   * null when there is none or it is damaged.
   */
  summary(): string | null;
}

/** Thin browser adapter; scheduling, atomic storage and ownership are tested
 * together in RecoveryCheckpoint. No dependency from simulation into UI. */
export function bindRecovery(battle: BattleScene): RecoveryControls {
  const recover = $<HTMLButtonElement>("recover-match");
  const dismiss = $<HTMLButtonElement>("dismiss-recovery");
  const dialog = $<HTMLDialogElement>("replace-recovery-dialog");
  const note = $("recovery-note");
  const retry = document.createElement("button");
  retry.id = "enable-recovery";
  retry.type = "button";
  retry.className = "pause-card";
  retry.textContent = "Enable recovery";
  retry.hidden = true;
  $("pause-menu").after(retry);
  closeDialogsOnEscape([dialog.id]);
  let current: GameState | null = null;
  let pending = false;
  let menuVisible = false;
  let lastText: string | null = null;
  let ready = false;

  const checkpoint = new RecoveryCheckpoint({
    store: browserSaveStore(),
    acquire: acquireRecovery,
    controlGroups: exportControlGroups,
    notify(message) {
      note.textContent = message;
      view.message = message;
    },
    confirmReplacement(previous) {
      $("replace-recovery-note").textContent =
        `${summary(previous)}. Replace this checkpoint when this match next saves automatically? Manual saves are kept.`;
      dialog.returnValue = "keep";
      return new Promise<boolean>((resolve) => {
        dialog.addEventListener(
          "close",
          () => resolve(dialog.returnValue === "replace"),
          { once: true },
        );
        openPausingDialog(dialog.id);
      });
    },
  });

  saveNowHandler = () => checkpoint.saveNow(view.state);

  const refresh = () => {
    try {
      lastText = checkpoint.read();
      $("recovery-banner").hidden = lastText === null;
      $("recovery-summary").textContent = lastText ? summary(lastText) : "";
    } catch {
      note.textContent = "Automatic recovery storage is unavailable.";
      $("recovery-banner").hidden = true;
    }
    recover.disabled = dismiss.disabled = !ready || pending;
  };
  const begin = async () => {
    pending = true;
    try {
      await checkpoint.begin(view.state, view.practice);
    } finally {
      pending = false;
    }
  };

  // UI already updates on a timer. Keep snapshot work outside the fixed-tick
  // loop and batch multiple elapsed intervals into one latest-state save.
  const poll = () => {
    // After a crash the live state may be half-updated: neither save it nor
    // settle the session until the player recovers or leaves (#793).
    if (crashGuard.crashed) return;
    const eligible =
      view.started && !view.replay && canSave(view.state, view.practice);
    if (!eligible) {
      if (current) checkpoint.leave();
      current = null;
      if (dialog.open) dialog.close("keep");
    } else if (current !== view.state) {
      if (dialog.open) dialog.close("keep");
      current = view.state;
      void begin();
    }
    checkpoint.update(view.state, !!eligible && !view.paused);
    retry.hidden = !eligible || checkpoint.active;
    retry.disabled = pending;
    const visible = !$("start-screen").hidden;
    if (visible && !menuVisible) refresh();
    menuVisible = visible;
  };
  const timer = window.setInterval(poll, 250);

  retry.addEventListener("click", () => {
    if (!pending && view.started && !view.replay) {
      note.textContent = "";
      void begin();
    }
  });
  /** Loads the checkpoint; resolves to null on success, else the reason. */
  const recoverMatch = async (): Promise<string | null> => {
    if (pending || !ready) return "Recovery is not ready yet.";
    current = null;
    pending = true;
    refresh();
    const result = await checkpoint.recover();
    pending = false;
    if (!result.ok) {
      note.textContent = result.reason;
      refresh();
      return result.reason;
    }
    current = result.state;
    $("start-screen").hidden = true;
    battle.loadSaved(result.state, result.saved.controlGroups);
    // This was not loaded from a manual slot: do not settle a stale manual
    // slot identity left by a previously continued match.
    view.resumedFromSave = false;
    view.message = "Recovered checkpoint loaded. Press Space to resume.";
    note.textContent = "";
    return null;
  };
  recover.addEventListener("click", () => void recoverMatch());
  crashGuard.onCrash(() => {
    checkpoint.halt();
    if (dialog.open) dialog.close("keep");
  });
  dismiss.addEventListener("click", async () => {
    if (pending || lastText === null) return;
    checkpoint.leave();
    current = null;
    pending = true;
    const expected = lastText;
    refresh();
    const removed = await checkpoint.dismiss(expected);
    pending = false;
    note.textContent = removed
      ? "Recovery checkpoint dismissed."
      : "Checkpoint is in use, changed, or could not be dismissed.";
    refresh();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === RECOVERY_KEY || event.key === null) refresh();
  });
  window.addEventListener(
    "pagehide",
    () => {
      window.clearInterval(timer);
      if (dialog.open) dialog.close("keep");
      checkpoint.leave();
    },
    { once: true },
  );
  void battle.ready.then(() => {
    ready = true;
    refresh();
  });
  refresh();
  return {
    recover: recoverMatch,
    summary: () => {
      try {
        const text = checkpoint.read();
        // Only a checkpoint that would load; a damaged one has no summary
        // here, so the crash dialog never offers it (#798 review).
        return recoverableCheckpoint(text) ? summary(text) : null;
      } catch {
        return null;
      }
    },
  };
}
