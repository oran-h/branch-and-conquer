/**
 * Keyboard focus on interface controls.
 *
 * A focused button that is hidden or disabled keeps keyboard focus until the
 * browser's focus fixup moves it to the page, which Chromium does a few
 * milliseconds later (3–23 ms measured after Start hid itself, issue #31).
 * A key pressed in that window still targets the control, and Enter or Space
 * would activate it again. These helpers treat such a control as stale.
 */

/**
 * The button, disclosure summary or dialog that a key event's target belongs
 * to, if any. These handle Space and Enter natively. Links are not included:
 * Space does not activate a link, so on the header's home link it stays the
 * pause shortcut, and Enter still follows the link. Form inputs outside
 * dialogs are not included either; the page has none.
 */
export function focusedControl(target: EventTarget | null): HTMLElement | null {
  return (
    (target as HTMLElement | null)?.closest?.("button,summary,dialog") ?? null
  );
}

/**
 * Whether a key event's target is a form field, which may use the arrow keys:
 * any input (a radio group, a range slider, a text field, and also a
 * checkbox, where the browser's own handling is harmless), a select or a
 * textarea. Buttons,
 * summaries and dialogs are not included: they do not use the arrow keys, so
 * the arrow keys still pan the camera, and never scroll the page, while one of
 * them has focus.
 */
export function usesArrowKeys(target: EventTarget | null): boolean {
  return !!(target as HTMLElement | null)?.closest?.("input,select,textarea");
}

/** A control can take native activation only while enabled and rendered. */
export function isUsable(control: HTMLElement): boolean {
  if (control instanceof HTMLButtonElement && control.disabled) return false;
  return control.checkVisibility();
}

/**
 * Releases focus from a button or summary inside `root` after a pointer click
 * on it, so the next Space reaches the pause shortcut instead of activating it
 * again (#483). A click that the keyboard or assistive technology dispatched
 * (Enter or Space on a focused control) has `detail` 0 and keeps focus, so
 * Tab + Space/Enter works as before (#74). Focus that the control's own
 * handler moved elsewhere on purpose is left alone.
 */
export function releasePointerFocus(root: HTMLElement): void {
  root.addEventListener("click", (event) => {
    if (event.detail === 0) return;
    const control = focusedControl(event.target);
    if (control && control === root.ownerDocument.activeElement) control.blur();
  });
}

let pointerActivated: HTMLElement | null = null;

/**
 * Records the control that each pointer click activates, before any of its
 * own handlers run, so a dialog it opens can tell whether its opener was
 * clicked with the mouse (#563). A keyboard-dispatched click (`detail` 0)
 * clears the record: Tab + Space/Enter keeps focus on the opener (#74).
 */
export function trackPointerActivation(doc: Document): void {
  doc.addEventListener(
    "click",
    (event) => {
      pointerActivated =
        event.detail === 0 ? null : focusedControl(event.target);
    },
    true,
  );
}

/** Whether the most recent click on `control` came from a pointer. */
export function activatedByPointer(control: Element | null): boolean {
  return control !== null && control === pointerActivated;
}

/**
 * Drops Enter on a stale focused control and moves focus to the page. Runs in
 * the capture phase, before any other handler or the native activation.
 * Space is handled by the battlefield's Space shortcut instead, so that the
 * press still counts as a pause toggle.
 */
export function guardStaleFocus(doc: Document): void {
  doc.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter") return;
      const control = focusedControl(event.target);
      if (!control || isUsable(control)) return;
      event.preventDefault();
      (event.target as HTMLElement).blur();
    },
    true,
  );
}
