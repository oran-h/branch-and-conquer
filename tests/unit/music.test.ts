import { expect, test } from "vitest";
import {
  LOOP_STEPS,
  STEP_SECONDS,
  frequency,
  musicMode,
  notesAt,
} from "../../apps/web/src/music";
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

test("the loop repeats exactly and every step has one arpeggio note", () => {
  for (let step = 0; step < LOOP_STEPS; step++) {
    expect(notesAt(step + LOOP_STEPS)).toEqual(notesAt(step));
    expect(notesAt(step).filter((n) => n.voice === "arpeggio")).toHaveLength(1);
  }
  expect(notesAt(-1)).toEqual(notesAt(LOOP_STEPS - 1));
});

test("bass lands on beats one and three of every bar", () => {
  const bassSteps = [...Array(LOOP_STEPS).keys()].filter((step) =>
    notesAt(step).some((n) => n.voice === "bass"),
  );
  expect(bassSteps).toEqual(
    [...Array(LOOP_STEPS / 4).keys()].map((beat) => beat * 4),
  );
});

test("notes stay in a comfortable range and the loop lasts about 20 seconds", () => {
  for (let step = 0; step < LOOP_STEPS; step++)
    for (const note of notesAt(step)) {
      const hz = frequency(note.midi);
      expect(hz).toBeGreaterThan(70);
      expect(hz).toBeLessThanOrEqual(440);
    }
  expect(frequency(69)).toBe(440);
  expect(LOOP_STEPS * STEP_SECONDS).toBeGreaterThan(15);
  expect(LOOP_STEPS * STEP_SECONDS).toBeLessThan(30);
});

test.each<[SoundKind, string]>([
  ["shot", "combat"],
  ["heavy-shot", "combat"],
  ["destroyed", "combat"],
  ["order", "interface"],
  ["purchase", "interface"],
  ["deploy", "interface"],
  ["cancel", "interface"],
  ["error", "interface"],
  ["produced", "interface"],
  ["attack-alert", "interface"],
  ["loss-alert", "interface"],
])("%s plays on the %s volume", (kind, category) => {
  expect(soundCategory(kind)).toBe(category);
});
