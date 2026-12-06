/** Full screen toggle for the whole game page (menu, battlefield and panels). */

const BUTTON_CLASS = "fullscreen-toggle";
const ICON_CLASS = "fullscreen-icon";

export function fullscreenButton(
  id: string,
  className: string,
  options?: { icon?: boolean },
): string {
  if (options?.icon) {
    return `<button id="${id}" class="${className} ${BUTTON_CLASS} ${ICON_CLASS}" type="button" aria-pressed="false" aria-label="Full screen" title="Full screen">⛶</button>`;
  }
  return `<button id="${id}" class="${className} ${BUTTON_CLASS}" type="button" aria-pressed="false">Full screen</button>`;
}

export function isFullscreen(): boolean {
  return document.fullscreenElement !== null;
}

/** Enters or leaves full screen; refusals (no user gesture, policy) are ignored. */
export async function toggleFullscreen(): Promise<void> {
  try {
    if (isFullscreen()) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    // The browser refused; the buttons keep reflecting the actual state.
  }
}

function updateButtons(): void {
  const active = isFullscreen();
  const label = active ? "Exit full screen" : "Full screen";
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    `.${BUTTON_CLASS}`,
  )) {
    button.setAttribute("aria-pressed", String(active));
    if (button.classList.contains(ICON_CLASS)) {
      button.setAttribute("aria-label", label);
      button.title = label;
    } else {
      button.textContent = label;
    }
  }
}

/** Connects every full screen button; hides them where it is unavailable. */
export function bindFullscreen(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>(
    `.${BUTTON_CLASS}`,
  );
  for (const button of buttons) {
    button.hidden = !document.fullscreenEnabled;
    button.addEventListener("click", () => void toggleFullscreen());
  }
  // Also covers leaving with Escape or the browser's own controls.
  document.addEventListener("fullscreenchange", updateButtons);
  updateButtons();
}
