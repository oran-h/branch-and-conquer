import { expect, test } from "vitest";
import { musicMode } from "../../apps/web/src/music";
import { soundCategory, type SoundKind } from "../../apps/web/src/audio";

const match = { started: true, paused: false, outcome: "playing" };

test.each([
  [{ ...match, started: false }, "stopped"],
  [{ ...match, started: false, settingsOpen: true }, "stopped"],
  [{ ...match, outcome: "won" }, "stopped"],
  [{ ...match, outcome: "lost", paused: true }, "stopped"],
  [{ ...match, paused: true }, "paused"],
  [{ ...match, paused: true, settingsOpen: false }, "paused"],
  [{ ...match, paused: true, settingsOpen: true }, "playing"],
  [match, "playing"],
] as const)("music for %j is %s", (state, expected) => {
  expect(musicMode(state)).toBe(expected);
});

test.each<[SoundKind, string]>([
  ["shot", "combat"],
  ["heavy-shot", "combat"],
  ["destroyed", "combat"],
  ["storm", "combat"],
  ["order", "interface"],
  ["purchase", "interface"],
  ["deploy", "interface"],
  ["cancel", "interface"],
  ["error", "interface"],
  ["produced", "interface"],
  ["attack-alert", "interface"],
  ["loss-alert", "interface"],
  ["restart-blast", "interface"],
  ["restart-lava", "interface"],
  ["restart-tsunami", "interface"],
])("%s plays on the %s volume", (kind, category) => {
  expect(soundCategory(kind)).toBe(category);
});
