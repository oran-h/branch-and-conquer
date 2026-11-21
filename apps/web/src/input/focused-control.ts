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
