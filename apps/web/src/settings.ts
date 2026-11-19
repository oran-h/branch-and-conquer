/**
 * Player preferences remembered between visits. They only affect
 * presentation, never the simulation.
 */
export type PanSpeed = "slow" | "normal" | "fast";

export interface Settings {
  sound: boolean;
  /** Master volume from 0 to 100. */
  volume: number;
  panSpeed: PanSpeed;
  showControlHints: boolean;
  teamMarkers: boolean;
}

export const PAN_SPEEDS: readonly PanSpeed[] = ["slow", "normal", "fast"];

/** Camera pan in world pixels per millisecond at zoom 1. */
export const PAN_SPEED_FACTORS: Record<PanSpeed, number> = {
  slow: 0.35,
  normal: 0.55,
  fast: 0.85,
};

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  sound: true,
  volume: 80,
  panSpeed: "normal",
  showControlHints: true,
  teamMarkers: false,
};

export const SETTINGS_KEY = "bac-settings";
/** Sound preference stored by builds before the settings menu. */
export const LEGACY_SOUND_KEY = "bac-sound";

/** Builds valid settings from untrusted stored data, falling back per field. */
export function parseSettings(
  raw: unknown,
  legacySound?: string | null,
): Settings {
  const value =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const sound =
    typeof value.sound === "boolean"
      ? value.sound
      : legacySound === "off"
        ? false
        : DEFAULT_SETTINGS.sound;
  const volume =
    typeof value.volume === "number" && Number.isFinite(value.volume)
      ? Math.round(Math.min(100, Math.max(0, value.volume)))
      : DEFAULT_SETTINGS.volume;
  const panSpeed = PAN_SPEEDS.includes(value.panSpeed as PanSpeed)
    ? (value.panSpeed as PanSpeed)
    : DEFAULT_SETTINGS.panSpeed;
  const showControlHints =
    typeof value.showControlHints === "boolean"
      ? value.showControlHints
      : DEFAULT_SETTINGS.showControlHints;
  const teamMarkers = value.teamMarkers === true;
  return { sound, volume, panSpeed, showControlHints, teamMarkers };
}

type Store = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Reads settings; unavailable or corrupt storage yields defaults. */
export function loadSettings(
  store: Store | undefined = browserStorage(),
): Settings {
  let raw: unknown;
  let legacy: string | null = null;
  try {
    const text = store?.getItem(SETTINGS_KEY);
    raw = text ? JSON.parse(text) : undefined;
  } catch {
    raw = undefined;
  }
  try {
    legacy = store?.getItem(LEGACY_SOUND_KEY) ?? null;
  } catch {
    legacy = null;
  }
  return parseSettings(raw, legacy);
}

/** Persists settings; failures (private mode, quota) are ignored. */
export function saveSettings(
  value: Settings,
  store: Store | undefined = browserStorage(),
): void {
  try {
    store?.setItem(SETTINGS_KEY, JSON.stringify(value));
  } catch {
    // Settings still apply for this visit.
  }
}

type Listener = (value: Readonly<Settings>) => void;
const listeners = new Set<Listener>();
let current: Settings = { ...DEFAULT_SETTINGS };

export function settings(): Readonly<Settings> {
  return current;
}

/** Loads stored settings into the current session and notifies listeners. */
export function initSettings(store?: Store): Readonly<Settings> {
  current = loadSettings(store);
  for (const listener of listeners) listener(current);
  return current;
}

/** Applies a change immediately, saves it, and notifies listeners. */
export function updateSettings(change: Partial<Settings>, store?: Store): void {
  current = parseSettings({ ...current, ...change });
  saveSettings(current, store);
  for (const listener of listeners) listener(current);
}

/** Calls `listener` now and after every change; returns an unsubscribe. */
export function onSettingsChange(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}
