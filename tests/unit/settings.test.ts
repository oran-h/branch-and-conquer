import { expect, test } from "vitest";
import { loadSettings } from "../../apps/web/src/settings";

function storedSettings(entries: [string, string][]) {
  const stored = new Map(entries);
  return loadSettings({
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => {
      stored.set(key, value);
    },
  });
}

test("corrupt saved settings restore defaults and keep the legacy sound choice", () => {
  expect(
    storedSettings([
      ["bac-settings", "{not json"],
      ["bac-sound", "off"],
    ]),
  ).toEqual({ sound: false, volume: 80, panSpeed: "normal" });
});

test("loads the saved sound, volume and pan speed", () => {
  const saved = { sound: false, volume: 35, panSpeed: "fast" };
  expect(storedSettings([["bac-settings", JSON.stringify(saved)]])).toEqual(
    saved,
  );
});
