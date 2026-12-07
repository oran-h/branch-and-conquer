import { onSettingsChange, settings } from "../settings";

/**
 * Phone mode on the page itself. While it is on, `html` carries the
 * `phone-mode` class; `styles/phone-mode.css` uses it to lock page scrolling
 * on touch devices and to stop hover tooltips sticking after a tap.
 */
export function bindPhoneModeUi(): void {
  onSettingsChange((current) => {
    const root = document.documentElement;
    const changed = root.classList.contains("phone-mode") !== current.phoneMode;
    root.classList.toggle("phone-mode", current.phoneMode);
    // The class changes the layout (the sidebar becomes a sheet, the bar
    // compacts), but the battlefield canvas only re-measures its container on a
    // window resize. Without one, a game that starts with Phone mode already on
    // keeps a canvas sized for the old layout (a narrow strip in portrait).
    if (changed)
      requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  });
}

/** A finger on the screen while Phone mode is on (never a mouse or a pen). */
export function phoneTouchPointer(event: PointerEvent): boolean {
  return settings().phoneMode && event.pointerType === "touch";
}
