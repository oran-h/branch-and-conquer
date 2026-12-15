/**
 * Teaches the Command panel divider's keyboard controls (#788). The first
 * time the divider gets keyboard focus, a short hint appears beside it for a
 * few seconds; after that it never shows again in this browser. The same
 * instructions stay available to assistive technology on every focus through
 * the divider's accessible description, so the visual hint is hidden from it
 * and nothing is announced twice.
 */

export const DIVIDER_HINT_KEY = "bac-divider-hint-seen";
/** How long the hint stays up, unless focus leaves or Escape closes it. */
export const DIVIDER_HINT_MS = 6000;

type Store = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Whether this browser has already shown the hint. */
export function dividerHintSeen(
  store: Store | undefined = browserStorage(),
): boolean {
  try {
    return store?.getItem(DIVIDER_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

/** Remembers that the hint was shown; without storage it may show again. */
export function markDividerHintSeen(
  store: Store | undefined = browserStorage(),
): void {
  try {
    store?.setItem(DIVIDER_HINT_KEY, "1");
  } catch {
    // The hint simply appears again on a later visit.
  }
}

/** The divider's permanent description and its once-only visual hint. */
export function dividerHintMarkup(): string {
  return (
    `<span id="sidebar-divider-help" hidden>Drag, or press the Left and Right arrow keys to resize the command panel. Hold Shift for bigger steps. Home or a double-click restores the default width.</span>` +
    `<span id="sidebar-divider-hint" class="sidebar-divider-hint" aria-hidden="true" hidden>Drag or <kbd>←</kbd><kbd>→</kbd> to resize · <kbd>Home</kbd> resets</span>`
  );
}

/**
 * Shows the hint on the divider's first keyboard focus. A pointer press also
 * focuses the divider, but a player who is already dragging needs no hint,
 * so focus that follows a pointer press is ignored.
 */
export function bindDividerHint(divider: HTMLElement): void {
  const hint = document.getElementById("sidebar-divider-hint");
  if (!hint) return;
  let timer = 0;
  let pointerFocus = false;
  // Shown on this page already. Kept here as well as in storage, so a
  // dismissed hint stays dismissed even when the browser refuses the write.
  let shown = false;
  const hide = () => {
    window.clearTimeout(timer);
    hint.hidden = true;
  };
  divider.addEventListener("pointerdown", () => {
    pointerFocus = true;
    hide();
  });
  divider.addEventListener("focus", () => {
    const fromPointer = pointerFocus;
    pointerFocus = false;
    if (fromPointer || shown || dividerHintSeen()) return;
    if (!divider.matches(":focus-visible")) return;
    shown = true;
    markDividerHintSeen();
    hint.hidden = false;
    timer = window.setTimeout(hide, DIVIDER_HINT_MS);
  });
  divider.addEventListener("blur", () => {
    pointerFocus = false;
    hide();
  });
  divider.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || hint.hidden) return;
    // Closing the hint is all Escape does here; the match's own Escape
    // handling waits for the next press.
    event.preventDefault();
    event.stopPropagation();
    hide();
  });
}
