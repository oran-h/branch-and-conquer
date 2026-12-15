/**
 * Player-chosen Command panel width (#188). The width is a display preference
 * only: it never changes simulation outcomes. Without a stored choice the
 * stylesheet's responsive default width applies.
 */

/** Narrowest panel; the same width the narrow-window layout already uses. */
export const MIN_SIDEBAR_WIDTH = 260;
/** Widest panel, so the battlefield always stays the main view. */
export const MAX_SIDEBAR_WIDTH = 480;
/** The battlefield keeps at least this much width beside the panel. */
export const MIN_BATTLEFIELD_WIDTH = 640;
/** Arrow-key step, and the larger step with Shift held. */
export const SIDEBAR_KEY_STEP = 16;
export const SIDEBAR_KEY_STEP_LARGE = 64;

export const SIDEBAR_WIDTH_KEY = "bac-sidebar-width";

/** Widest panel the current window allows, never below the minimum. */
export function maxSidebarWidth(viewportWidth: number): number {
  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(MAX_SIDEBAR_WIDTH, viewportWidth - MIN_BATTLEFIELD_WIDTH),
  );
}

/** Keeps a requested width inside the panel and battlefield limits. */
export function clampSidebarWidth(
  width: number,
  viewportWidth: number,
): number {
  const max = maxSidebarWidth(viewportWidth);
  return Math.round(Math.min(max, Math.max(MIN_SIDEBAR_WIDTH, width)));
}

/**
 * Production tiles per row at a given panel width. Tiles keep roughly the
 * default size, so a wider panel shows more of them per row instead of
 * stretching each one.
 */
export function productionColumns(sidebarWidth: number): number {
  return Math.max(3, Math.floor((sidebarWidth - 60) / 82));
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function browserStorage(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Reads a stored width; missing, corrupt or out-of-range values yield null. */
export function parseSidebarWidth(
  text: string | null | undefined,
): number | null {
  if (!text) return null;
  const width = Number(text);
  if (
    !Number.isFinite(width) ||
    width < MIN_SIDEBAR_WIDTH ||
    width > MAX_SIDEBAR_WIDTH
  )
    return null;
  return Math.round(width);
}

export function loadSidebarWidth(
  store: Store | undefined = browserStorage(),
): number | null {
  try {
    return parseSidebarWidth(store?.getItem(SIDEBAR_WIDTH_KEY));
  } catch {
    return null;
  }
}

/** Stores a width, or forgets it (null) to return to the default. */
export function saveSidebarWidth(
  width: number | null,
  store: Store | undefined = browserStorage(),
): void {
  try {
    if (width === null) store?.removeItem(SIDEBAR_WIDTH_KEY);
    else store?.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(width)));
  } catch {
    // The width still applies for this visit.
  }
}
