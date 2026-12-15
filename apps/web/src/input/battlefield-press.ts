/**
 * Marks the battlefield while a mouse button pressed on its canvas is held.
 * Phaser drops a release over anything but the canvas, so an overlay that
 * takes clicks (the attack alert, #752) lets the pointer through meanwhile.
 * CSS `:active` covers only the primary button, and right-drags order lines.
 *
 * Only a mouse press is marked. A touch stays with the element it started on,
 * and Phaser cancels canvas touches, so no `mouseup` would follow to clear a
 * mark set by `pointerdown`.
 */
export function markBattlefieldPress(battlefield: HTMLElement): void {
  const release = () => delete battlefield.dataset.pressed;
  battlefield.addEventListener("mousedown", (event) => {
    if ((event.target as Element).tagName === "CANVAS")
      battlefield.dataset.pressed = "true";
  });
  // `mouseup` on the window runs after the canvas has taken the release.
  window.addEventListener("mouseup", (event) => {
    if (!event.buttons) release();
  });
  window.addEventListener("pointercancel", release);
  window.addEventListener("blur", release);
}
