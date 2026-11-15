import { expect, test } from "vitest";
import { loadSettings } from "../../apps/web/src/settings";

test("corrupt saved settings restore defaults and keep the legacy sound choice", () => {
  const stored = new Map([
    ["bac-settings", "{not json"],
    ["bac-sound", "off"],
  ]);
  expect(
    loadSettings({
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => {
        stored.set(key, value);
      },
    }),
  ).toEqual({ sound: false, volume: 80, panSpeed: "normal" });
});
