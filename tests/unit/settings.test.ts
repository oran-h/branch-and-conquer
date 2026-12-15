import { afterEach, expect, test } from "vitest";
import {
  DEFAULT_SETTINGS,
  GAME_SPEED_FACTORS,
  SETTINGS_KEY,
  initSettings,
  loadSettings,
  onSettingsChange,
  parseSettings,
  saveSettings,
  settings,
  updateSettings,
} from "../../apps/web/src/settings";

afterEach(() => initSettings({ getItem: () => null, setItem: () => {} }));

test.each([null, undefined, "bad", 2, [], {}])(
  "untrusted settings %j fall back per field",
  (raw) => {
    expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
  },
);
test("valid preferences survive saving and a fresh load, with legacy sound migration", () => {
  const values = new Map<string, string>([["bac-sound", "off"]]);
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  expect(loadSettings(store).sound).toBe(false);
  const value = {
    sound: true,
    voiceAnnouncer: false,
    volume: 35,
    musicVolume: 20,
    combatVolume: 0,
    interfaceVolume: 75,
    panSpeed: "fast" as const,
    edgeScroll: false,
    gameSpeed: "slow" as const,
    showControlHints: false,
    showNextSteps: false,
    showLiveEvents: true,
    showDetailedObjectives: false,
    showExtendedUnitDetails: true,
    teamMarkers: true,
    showAttackRangeRings: false,
    territoryDisplay: "minimal" as const,
    phoneMode: true,
  };
  saveSettings(value, store);
  expect(loadSettings(store)).toEqual(value);
  values.set(SETTINGS_KEY, "{broken");
  expect(loadSettings(store)).toEqual({ ...DEFAULT_SETTINGS, sound: false });
});
test("a missing stored range-ring value means on", () => {
  expect(parseSettings({}).showAttackRangeRings).toBe(true);
  const store = {
    getItem: (key: string) =>
      key === SETTINGS_KEY ? JSON.stringify({ volume: 35 }) : null,
    setItem: () => {},
  };
  expect(loadSettings(store).showAttackRangeRings).toBe(true);
});
test("an explicit range-ring choice survives a fresh load", () => {
  const values = new Map<string, string>([
    [SETTINGS_KEY, JSON.stringify({ showAttackRangeRings: false })],
  ]);
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  expect(loadSettings(store).showAttackRangeRings).toBe(false);
  updateSettings({ showAttackRangeRings: true }, store);
  expect(loadSettings(store).showAttackRangeRings).toBe(true);
  expect(
    parseSettings({ showAttackRangeRings: "yes" }).showAttackRangeRings,
  ).toBe(true);
});
test("the next-steps checklist (#607 / #939) stays off unless the player turns it on", () => {
  expect(DEFAULT_SETTINGS.showNextSteps).toBe(false);
  expect(parseSettings({ volume: 35 }).showNextSteps).toBe(false);
  expect(parseSettings({ showNextSteps: true }).showNextSteps).toBe(true);
  expect(parseSettings({ showNextSteps: "no" }).showNextSteps).toBe(false);
});
test("HUD overlay prefs default clean and round-trip (#939)", () => {
  expect(DEFAULT_SETTINGS.showLiveEvents).toBe(false);
  expect(DEFAULT_SETTINGS.showDetailedObjectives).toBe(true);
  expect(DEFAULT_SETTINGS.showExtendedUnitDetails).toBe(false);
  expect(parseSettings({}).showLiveEvents).toBe(false);
  expect(parseSettings({ showLiveEvents: true }).showLiveEvents).toBe(true);
  expect(
    parseSettings({ showDetailedObjectives: false }).showDetailedObjectives,
  ).toBe(false);
  expect(
    parseSettings({ showExtendedUnitDetails: true }).showExtendedUnitDetails,
  ).toBe(true);
});
test("territory display (#950) defaults to standard and rejects unknown values", () => {
  expect(DEFAULT_SETTINGS.territoryDisplay).toBe("standard");
  expect(parseSettings({ volume: 35 }).territoryDisplay).toBe("standard");
  expect(parseSettings({ territoryDisplay: "hidden" }).territoryDisplay).toBe(
    "hidden",
  );
  expect(parseSettings({ territoryDisplay: "loud" }).territoryDisplay).toBe(
    "standard",
  );
});
test.each([
  [NaN, 100],
  [Infinity, 100],
  [-5, 0],
  [101, 100],
  [34.6, 35],
])("volume %s becomes %s", (volume, expected) => {
  expect(parseSettings({ volume }).volume).toBe(expected);
});
test("settings saved before category volumes keep their values and gain the defaults", () => {
  const saved = {
    sound: false,
    volume: 35,
    panSpeed: "slow",
    showControlHints: false,
  };
  expect(parseSettings(saved)).toEqual({
    // Other settings added since (game speed, team markers)
    // get their defaults too.
    ...DEFAULT_SETTINGS,
    ...saved,
    musicVolume: DEFAULT_SETTINGS.musicVolume,
    combatVolume: DEFAULT_SETTINGS.combatVolume,
    interfaceVolume: DEFAULT_SETTINGS.interfaceVolume,
  });
});
test("recording and effect defaults use full gain; saved manual preferences still round-trip", () => {
  expect(DEFAULT_SETTINGS.combatVolume).toBe(100);
  expect(DEFAULT_SETTINGS.interfaceVolume).toBe(100);
  expect(DEFAULT_SETTINGS.musicVolume).toBe(100);
  expect(DEFAULT_SETTINGS.volume).toBe(100);
});
test.each(["musicVolume", "combatVolume", "interfaceVolume"] as const)(
  "%s is clamped, rounded, and falls back on bad values independently",
  (key) => {
    expect(parseSettings({ [key]: -5 })[key]).toBe(0);
    expect(parseSettings({ [key]: 101 })[key]).toBe(100);
    expect(parseSettings({ [key]: 34.6 })[key]).toBe(35);
    expect(parseSettings({ [key]: "5", volume: 40 })).toEqual({
      ...DEFAULT_SETTINGS,
      volume: 40,
    });
  },
);
test("wrong field types do not override defaults or the legacy sound choice", () => {
  expect(
    parseSettings(
      {
        sound: "yes",
        voiceAnnouncer: "no",
        volume: "5",
        panSpeed: "turbo",
        showControlHints: 0,
        teamMarkers: "yes",
        terrainStyle: "cartoon",
      },
      "off",
    ),
  ).toEqual({ ...DEFAULT_SETTINGS, sound: false });
});
test("unavailable reads/writes do not stop preferences applying or listeners updating", () => {
  const unavailable = {
    getItem: () => {
      throw Error("blocked");
    },
    setItem: () => {
      throw Error("quota");
    },
  };
  initSettings(unavailable);
  const seen: number[] = [];
  const stop = onSettingsChange((value) => seen.push(value.volume));
  updateSettings({ volume: 35 }, unavailable);
  expect(settings().volume).toBe(35);
  stop();
  updateSettings({ volume: 60 }, unavailable);
  expect(seen).toEqual([100, 35]);
});

test.each([undefined, "turbo", 2, null, "NORMAL"])(
  "an invalid stored game speed %j falls back to normal",
  (gameSpeed) => {
    expect(parseSettings({ gameSpeed }).gameSpeed).toBe("normal");
  },
);
test.each(["slow", "normal", "fast"] as const)(
  "game speed %s is kept and has a positive time factor",
  (gameSpeed) => {
    expect(parseSettings({ gameSpeed }).gameSpeed).toBe(gameSpeed);
    expect(GAME_SPEED_FACTORS[gameSpeed]).toBeGreaterThan(0);
  },
);
test("settings saved before the voice announcer keep their choices and enable it", () => {
  const older = { sound: false, volume: 40, panSpeed: "slow" };
  expect(parseSettings(older)).toEqual({
    ...DEFAULT_SETTINGS,
    ...older,
    voiceAnnouncer: true,
  });
  expect(parseSettings({ voiceAnnouncer: false }).voiceAnnouncer).toBe(false);
});

// Old style choices are retired; other preferences must survive the transition.
test.each(["classic", "realistic"])(
  "loads retired terrain style %s without resetting other preferences",
  (terrainStyle) => {
    const values = new Map([
      [
        SETTINGS_KEY,
        JSON.stringify({
          terrainStyle,
          sound: false,
          volume: 35,
          panSpeed: "fast",
          gameSpeed: "slow",
          showControlHints: false,
          teamMarkers: true,
        }),
      ],
    ]);
    const store = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    const migrated = loadSettings(store);
    expect(migrated).toEqual({
      ...DEFAULT_SETTINGS,
      sound: false,
      volume: 35,
      panSpeed: "fast",
      gameSpeed: "slow",
      showControlHints: false,
      teamMarkers: true,
    });
    saveSettings(migrated, store);
    expect(JSON.parse(values.get(SETTINGS_KEY)!)).not.toHaveProperty(
      "terrainStyle",
    );
    expect(loadSettings(store)).toEqual(migrated);
  },
);
test("phone mode is off unless a stored value is exactly true", () => {
  expect(parseSettings({}).phoneMode).toBe(false);
  expect(parseSettings({ phoneMode: "yes" }).phoneMode).toBe(false);
  expect(parseSettings({ phoneMode: true }).phoneMode).toBe(true);
});
