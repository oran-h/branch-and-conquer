import { afterEach, expect, test, vi } from "vitest";
import { audible, channel } from "../../apps/web/src/audio";
import { synthesize } from "../../apps/web/src/soundscape/synth";
import {
  firingVoices,
  MAX_WEAPON_VOICES,
  playFiringSound,
  stopFiringSounds,
} from "../../apps/web/src/soundscape/weapon-player";

vi.mock("../../apps/web/src/audio", () => ({
  audible: vi.fn(() => true),
  channel: vi.fn(),
}));
vi.mock("../../apps/web/src/soundscape/synth", () => ({
  synthesize: vi.fn(() => ({ stop: vi.fn() })),
}));

afterEach(() => {
  stopFiringSounds();
  vi.clearAllMocks();
  vi.mocked(audible).mockReturnValue(true);
});

function clock() {
  const context = { currentTime: 0 } as AudioContext;
  vi.mocked(channel).mockReturnValue({ context, input: {} as AudioNode });
  return context;
}

test("large firefights are bounded, same-kind bursts are limited, and ended voices release capacity", () => {
  const context = clock();
  expect(playFiringSound("tank")).toBe(true);
  expect(playFiringSound("tank")).toBe(false);
  for (let i = 1; i < 40; i++) {
    Object.defineProperty(context, "currentTime", {
      value: i * 0.11,
      configurable: true,
    });
    playFiringSound("tank");
  }
  expect(firingVoices()).toBe(MAX_WEAPON_VOICES);
  expect(playFiringSound("soldier")).toBe(false);
  for (const call of vi.mocked(synthesize).mock.calls) call[4]?.();
  expect(firingVoices()).toBe(0);
  expect(playFiringSound("soldier")).toBe(true);
});

test("mute, absent Web Audio and unarmed kinds allocate no voices", () => {
  clock();
  expect(playFiringSound("harvester")).toBe(false);
  vi.mocked(audible).mockReturnValue(false);
  expect(playFiringSound("soldier")).toBe(false);
  vi.mocked(audible).mockReturnValue(true);
  vi.mocked(channel).mockReturnValue(undefined);
  expect(playFiringSound("soldier")).toBe(false);
  expect(synthesize).not.toHaveBeenCalled();
});

test("pause/restart cancels scheduled bursts and clears throttles without orphaning handles", () => {
  clock();
  playFiringSound("aircraft");
  const handles = vi.mocked(synthesize).mock.results.map((r) => r.value);
  expect(firingVoices()).toBe(3);
  stopFiringSounds();
  for (const handle of handles) expect(handle.stop).toHaveBeenCalledOnce();
  expect(firingVoices()).toBe(0);
  expect(playFiringSound("aircraft")).toBe(true);
  // Old sources ending after restart must not remove the new run's voices.
  for (const call of vi.mocked(synthesize).mock.calls.slice(0, 3)) call[4]?.();
  expect(firingVoices()).toBe(3);
});
