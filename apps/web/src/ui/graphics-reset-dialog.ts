import Phaser from "phaser";
import { GraphicsReset, type GraphicsStatus } from "../game/graphics-reset";
import { view } from "../game/session";
import { saveRecoveryNow } from "./recovery-ui";

/**
 * The notice shown while the browser resets the graphics (#799). It cannot be
 * dismissed: behind it the battlefield is blank. It closes by itself when the
 * graphics return, or offers a reload if they do not.
 */
function createDialog(): HTMLDialogElement {
  const dialog = document.createElement("dialog");
  dialog.id = "graphics-reset-dialog";
  dialog.className = "graphics-reset-dialog";
  dialog.setAttribute("closedby", "none");
  dialog.setAttribute("aria-labelledby", "graphics-reset-title");
  dialog.setAttribute("aria-describedby", "graphics-reset-note");
  dialog.innerHTML = `<h2 id="graphics-reset-title"></h2>
    <p id="graphics-reset-note"></p>
    <button id="graphics-reload" type="button" class="primary-button" hidden>Reload the game</button>
    <p id="graphics-reload-note" class="graphics-reset-status" role="status" aria-live="polite"></p>`;
  document.body.append(dialog);
  return dialog;
}

export function bindGraphicsReset(game: Phaser.Game): void {
  const dialog = createDialog();
  const title = dialog.querySelector<HTMLElement>("#graphics-reset-title")!;
  const note = dialog.querySelector<HTMLElement>("#graphics-reset-note")!;
  const reload = dialog.querySelector<HTMLButtonElement>("#graphics-reload")!;
  const reloadNote = dialog.querySelector<HTMLElement>(
    "#graphics-reload-note",
  )!;
  /** Whether this reset paused a running match (and so owes a message). */
  let heldMatch = false;
  let unsavedReloadConfirmed = false;

  const show = (status: GraphicsStatus) => {
    if (status === "running") {
      dialog.close();
      if (heldMatch) view.message = "Graphics restored. Press Space to resume.";
      heldMatch = false;
      return;
    }
    const stalled = status === "stalled";
    title.textContent = stalled
      ? "The graphics did not come back"
      : "Graphics are restarting…";
    note.textContent = stalled
      ? view.started && !view.replay
        ? "The browser has not restored the graphics. Reload the game to continue. Your match is saved first, so after reloading choose Recover previous match."
        : "The browser has not restored the graphics. Reload the game to continue."
      : heldMatch
        ? "The browser reset the graphics. Your match is paused and stays paused until you resume it."
        : "The browser reset the graphics. This usually takes a few seconds.";
    reload.hidden = !stalled;
    reload.textContent = "Reload the game";
    reloadNote.textContent = "";
    unsavedReloadConfirmed = false;
    if (!dialog.open) dialog.showModal();
    if (stalled) reload.focus();
  };

  const graphics = new GraphicsReset({
    hold: () => {
      heldMatch =
        view.started &&
        !view.paused &&
        !view.replay &&
        view.state.outcome === "playing";
      // A replay is held by the open dialog itself (see MatchLoop).
      if (heldMatch) view.paused = true;
    },
    onChange: show,
  });

  // There is nothing to return to behind this dialog.
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  dialog.addEventListener("close", () => {
    if (graphics.status !== "running") dialog.showModal();
  });

  reload.addEventListener("click", () => {
    // The simulation is intact (only the GPU was lost), so save it as it is
    // now: the regular checkpoint can be up to a minute old.
    const inMatch = view.started && !view.replay;
    if (!inMatch || saveRecoveryNow() || unsavedReloadConfirmed) {
      window.location.reload();
      return;
    }
    unsavedReloadConfirmed = true;
    reload.textContent = "Reload without saving";
    reloadNote.textContent =
      "This match could not be saved (it may be a practice match, or recovery is in use in another tab). Reloading loses progress since the last checkpoint.";
  });

  game.renderer.on(Phaser.Renderer.Events.LOSE_WEBGL, () => graphics.lost());
  game.renderer.on(Phaser.Renderer.Events.RESTORE_WEBGL, () =>
    graphics.restored(),
  );
}
