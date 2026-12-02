/**
 * Player preferences remembered between visits. They never change simulation
 * outcomes: game speed only changes how fast real time feeds the fixed ticks.
 */
export type PanSpeed = "slow" | "normal" | "fast";
export type GameSpeed = "slow" | "normal" | "fast";
/** Battlefield territory overlay (#950); never changes simulation ownership. */
export type TerritoryDisplay = "standard" | "minimal" | "hidden";

export interface Settings {
  sound: boolean;
  /** Spoken announcements (#337); heard only while `sound` is on. */
  voiceAnnouncer: boolean;
  /** Master volume from 0 to 100. */
  volume: number;
  /** Background music volume from 0 to 100, relative to the master volume. */
  musicVolume: number;
  /** Shots and destruction, from 0 to 100, relative to the master volume. */
  combatVolume: number;
  /** Orders, purchases, unit-ready and alert sounds, from 0 to 100, relative to the master volume. */
  interfaceVolume: number;
  panSpeed: PanSpeed;
  edgeScroll: boolean;
  gameSpeed: GameSpeed;
  showControlHints: boolean;
  /** Whether skirmishes show the "Next steps" checklist (#607). */
  showNextSteps: boolean;
  /** Whether the live Events feed appears over the battlefield (#939). */
  showLiveEvents: boolean;
  /** Whether the objective line under the title shows the detail sentence (#939). */
  showDetailedObjectives: boolean;
  /** Whether selection ability/damage/class copy stays expanded (#939). */
  showExtendedUnitDetails: boolean;
  teamMarkers: boolean;
  /** Whether the game draws attack range rings (#181). */
  showAttackRangeRings: boolean;
  /**
   * How strongly the battlefield draws territory borders (#950). The minimap
   * always keeps clearer ownership colors. Presentation only.
   */
  territoryDisplay: TerritoryDisplay;
  /** Touch controls on the battlefield; off keeps mouse and keyboard play unchanged. */
  phoneMode: boolean;
}

export type VolumeSetting =
  "volume" | "musicVolume" | "combatVolume" | "interfaceVolume";

export const PAN_SPEEDS: readonly PanSpeed[] = ["slow", "normal", "fast"];

/** Camera pan in world pixels per millisecond at zoom 1. */
export const PAN_SPEED_FACTORS: Record<PanSpeed, number> = {
  slow: 0.35,
  normal: 0.55,
  fast: 0.85,
};

export const GAME_SPEEDS: readonly GameSpeed[] = ["slow", "normal", "fast"];

export const TERRITORY_DISPLAYS: readonly TerritoryDisplay[] = [
  "standard",
  "minimal",
  "hidden",
];

/**
 * Game time per real time. Each tick stays the same length of game time;
 * a faster speed runs more ticks per real second.
 */
export const GAME_SPEED_FACTORS: Record<GameSpeed, number> = {
  slow: 0.5,
  normal: 1,
  fast: 1.5,
};

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  sound: true,
  voiceAnnouncer: true,
  volume: 100,
  // Full source level by default. Saved manual levels are retained.
  musicVolume: 100,
  combatVolume: 100,
  interfaceVolume: 100,
  panSpeed: "normal",
  edgeScroll: true,
  gameSpeed: "normal",
  showControlHints: true,
  showNextSteps: false,
  showLiveEvents: false,
  showDetailedObjectives: true,
  showExtendedUnitDetails: false,
  teamMarkers: false,
  showAttackRangeRings: true,
  territoryDisplay: "standard",
  phoneMode: false,
};

/** HUD & interface fields restored by the Settings "Restore default HUD" action (#939). */
export const HUD_INTERFACE_DEFAULTS: Readonly<
  Pick<
    Settings,
    | "showControlHints"
    | "showNextSteps"
    | "showLiveEvents"
    | "showDetailedObjectives"
    | "showExtendedUnitDetails"
  >
> = {
  showControlHints: DEFAULT_SETTINGS.showControlHints,
  showNextSteps: DEFAULT_SETTINGS.showNextSteps,
  showLiveEvents: DEFAULT_SETTINGS.showLiveEvents,
  showDetailedObjectives: DEFAULT_SETTINGS.showDetailedObjectives,
  showExtendedUnitDetails: DEFAULT_SETTINGS.showExtendedUnitDetails,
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
  const voiceAnnouncer =
    typeof value.voiceAnnouncer === "boolean"
      ? value.voiceAnnouncer
      : DEFAULT_SETTINGS.voiceAnnouncer;
  // Settings saved before a volume existed get its default.
  const percent = (key: VolumeSetting) => {
    const raw = value[key];
    return typeof raw === "number" && Number.isFinite(raw)
      ? Math.round(Math.min(100, Math.max(0, raw)))
      : DEFAULT_SETTINGS[key];
  };
  const panSpeed = PAN_SPEEDS.includes(value.panSpeed as PanSpeed)
    ? (value.panSpeed as PanSpeed)
    : DEFAULT_SETTINGS.panSpeed;
  const edgeScroll =
    typeof value.edgeScroll === "boolean"
      ? value.edgeScroll
      : DEFAULT_SETTINGS.edgeScroll;
  const gameSpeed = GAME_SPEEDS.includes(value.gameSpeed as GameSpeed)
    ? (value.gameSpeed as GameSpeed)
    : DEFAULT_SETTINGS.gameSpeed;
  const showControlHints =
    typeof value.showControlHints === "boolean"
      ? value.showControlHints
      : DEFAULT_SETTINGS.showControlHints;
  const showNextSteps =
    typeof value.showNextSteps === "boolean"
      ? value.showNextSteps
      : DEFAULT_SETTINGS.showNextSteps;
  const showLiveEvents =
    typeof value.showLiveEvents === "boolean"
      ? value.showLiveEvents
      : DEFAULT_SETTINGS.showLiveEvents;
  const showDetailedObjectives =
    typeof value.showDetailedObjectives === "boolean"
      ? value.showDetailedObjectives
      : DEFAULT_SETTINGS.showDetailedObjectives;
  const showExtendedUnitDetails =
    typeof value.showExtendedUnitDetails === "boolean"
      ? value.showExtendedUnitDetails
      : DEFAULT_SETTINGS.showExtendedUnitDetails;
  const teamMarkers = value.teamMarkers === true;
  const showAttackRangeRings =
    typeof value.showAttackRangeRings === "boolean"
      ? value.showAttackRangeRings
      : DEFAULT_SETTINGS.showAttackRangeRings;
  const territoryDisplay = TERRITORY_DISPLAYS.includes(
    value.territoryDisplay as TerritoryDisplay,
  )
    ? (value.territoryDisplay as TerritoryDisplay)
    : DEFAULT_SETTINGS.territoryDisplay;
  const phoneMode = value.phoneMode === true;
  return {
    sound,
    voiceAnnouncer,
    volume: percent("volume"),
    musicVolume: percent("musicVolume"),
    combatVolume: percent("combatVolume"),
    interfaceVolume: percent("interfaceVolume"),
    panSpeed,
    edgeScroll,
    gameSpeed,
    showControlHints,
    showNextSteps,
    showLiveEvents,
    showDetailedObjectives,
    showExtendedUnitDetails,
    teamMarkers,
    showAttackRangeRings,
    territoryDisplay,
    phoneMode,
  };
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
