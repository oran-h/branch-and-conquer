import { $ } from "./dom";
import { bindDividerHint, dividerHintMarkup } from "./divider-hint";
import {
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_KEY_STEP,
  SIDEBAR_KEY_STEP_LARGE,
  clampSidebarWidth,
  loadSidebarWidth,
  maxSidebarWidth,
  productionColumns,
  saveSidebarWidth,
} from "./sidebar-width";

/**
 * The divider between the battlefield and the Command panel (#188). It is a
 * focusable window splitter: drag it, or use the arrow keys (Shift for larger
 * steps). Double-click or Home returns to the default width. Its keyboard
 * use is described to assistive technology and, once, shown as a hint (#788).
 */
export function sidebarDivider(): string {
  return `<div id="sidebar-divider" class="sidebar-divider" role="separator" aria-orientation="vertical" aria-label="Command panel width" aria-describedby="sidebar-divider-help" tabindex="0" title="Drag to resize the command panel. Double-click or press Home to reset.">${dividerHintMarkup()}</div>`;
}

/**
 * Applies the stored width and wires the divider. `onResize` runs once after
 * each change to the battlefield's size, before the next frame is drawn, so
 * the renderer follows the new size immediately instead of on its next
 * periodic check.
 */
export function bindSidebarResize(onResize: () => void): void {
  const layout = document.querySelector<HTMLElement>(".command-layout");
  const sidebar = document.querySelector<HTMLElement>(".sidebar");
  const divider = $("sidebar-divider");
  if (!layout || !sidebar || !divider) return;

  let preferred = loadSidebarWidth();
  // Resizing the renderer clears its canvas. An animation-frame callback can
  // run after the game has already drawn that frame, so the cleared canvas
  // was shown as a black flash on every step (#875). A microtask runs right
  // after the input event, before the next frame is drawn.
  let pending = false;
  const notify = () => {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      onResize();
    });
  };
  const currentWidth = () => sidebar.getBoundingClientRect().width;
  const describe = () => {
    const width = Math.round(currentWidth());
    divider.setAttribute("aria-valuenow", String(width));
    divider.setAttribute("aria-valuemin", String(MIN_SIDEBAR_WIDTH));
    divider.setAttribute(
      "aria-valuemax",
      String(maxSidebarWidth(window.innerWidth)),
    );
    divider.setAttribute(
      "aria-valuetext",
      `${width} pixels${preferred === null ? " (default)" : ""}`,
    );
  };
  const apply = () => {
    if (preferred === null) {
      layout.style.removeProperty("--sidebar-width");
      layout.style.removeProperty("--production-columns");
      delete layout.dataset.sidebarWidth;
    } else {
      const width = clampSidebarWidth(preferred, window.innerWidth);
      layout.style.setProperty("--sidebar-width", `${width}px`);
      layout.style.setProperty(
        "--production-columns",
        String(productionColumns(width)),
      );
      layout.dataset.sidebarWidth = "custom";
    }
    describe();
    notify();
  };
  const setWidth = (width: number | null, persist: boolean) => {
    preferred =
      width === null ? null : clampSidebarWidth(width, window.innerWidth);
    apply();
    if (persist) saveSidebarWidth(preferred);
  };

  let drag: { pointerId: number; startX: number; startWidth: number } | null =
    null;
  divider.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    divider.focus();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: currentWidth(),
    };
    divider.setPointerCapture(event.pointerId);
    document.body.classList.add("sidebar-resizing");
  });
  divider.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    // The panel is on the right: moving the divider left widens it.
    setWidth(drag.startWidth + drag.startX - event.clientX, false);
  });
  const endDrag = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag = null;
    document.body.classList.remove("sidebar-resizing");
    if (divider.hasPointerCapture(event.pointerId))
      divider.releasePointerCapture(event.pointerId);
    saveSidebarWidth(preferred);
  };
  divider.addEventListener("pointerup", endDrag);
  divider.addEventListener("pointercancel", endDrag);
  divider.addEventListener("lostpointercapture", endDrag);
  divider.addEventListener("dblclick", () => setWidth(null, true));

  divider.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? SIDEBAR_KEY_STEP_LARGE : SIDEBAR_KEY_STEP;
    let width: number | null;
    if (event.key === "ArrowLeft") width = currentWidth() + step;
    else if (event.key === "ArrowRight") width = currentWidth() - step;
    else if (event.key === "Home") width = null;
    else return;
    // Keep the camera's arrow-key pan and other shortcuts out of it.
    event.preventDefault();
    event.stopPropagation();
    setWidth(width, true);
  });

  // A smaller window can lower the allowed maximum; the stored choice stays,
  // so a larger window restores it.
  window.addEventListener("resize", () => {
    if (preferred === null) describe();
    else apply();
  });
  bindDividerHint(divider);
  apply();
}
