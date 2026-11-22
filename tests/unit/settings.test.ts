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
    volume: 35,
    panSpeed: "fast" as const,
    gameSpeed: "slow" as const,
    showControlHints: false,
    teamMarkers: true,
    showAttackRangeRings: false,
    terrainStyle: "realistic" as const,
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
test.each([
  [NaN, 80],
  [Infinity, 80],
  [-5, 0],
  [101, 100],
  [34.6, 35],
])("volume %s becomes %s", (volume, expected) => {
  expect(parseSettings({ volume }).volume).toBe(expected);
});
test("wrong field types do not override defaults or the legacy sound choice", () => {
  expect(
    parseSettings(
      {
        sound: "yes",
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
  expect(seen).toEqual([80, 35]);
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
