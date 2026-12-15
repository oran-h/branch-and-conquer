import { afterEach, expect, test, vi } from "vitest";
import {
  installSampleBuffer,
  playSample,
  resetSampleBankForTests,
  sampleVoices,
  stopSampleVoices,
} from "../../apps/web/src/soundscape/sample-bank";
import { MatchAudio } from "../../apps/web/src/soundscape/match-audio";
import { FLAT_MIX } from "../../apps/web/src/soundscape/spatial";
import { SFX_FILES } from "../../apps/web/src/soundscape/sample-catalog";

const audibleState = { combat: true, interface: true };

vi.mock("../../apps/web/src/audio", async (original) => {
  const actual = await original<typeof import("../../apps/web/src/audio")>();
  return {
    ...actual,
    audible: (category: "combat" | "interface" | "music") =>
      category === "music" ? true : audibleState[category],
    registerSoundSamplePlayer: vi.fn(),
    channel: () => {
      const context = {
        currentTime: 0,
        createBufferSource: () => {
          const source = {
            buffer: null as AudioBuffer | null,
            playbackRate: { value: 1 },
            connect: vi.fn(),
            disconnect: vi.fn(),
            start: vi.fn(),
            stop: vi.fn(),
            onended: null as (() => void) | null,
          };
          return source;
        },
        createGain: () => ({
          gain: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        }),
        createStereoPanner: () => ({
          pan: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        }),
      };
      return { context, input: { connect: vi.fn() } };
    },
  };
});

vi.mock("../../apps/web/src/music", async (original) => ({
  ...(await original<typeof import("../../apps/web/src/music")>()),
  updateMusic: vi.fn(),
}));

afterEach(() => {
  resetSampleBankForTests();
  audibleState.combat = true;
  audibleState.interface = true;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function fakeBuffer(): AudioBuffer {
  return {
    duration: 0.2,
    length: 8,
    numberOfChannels: 1,
    sampleRate: 44100,
  } as AudioBuffer;
}

test("combat mute stops combat samples but leaves interface samples playing", () => {
  vi.stubGlobal("document", { hidden: false });
  for (const path of [...SFX_FILES.rifle, ...SFX_FILES["ui-order"]]) {
    installSampleBuffer(path, fakeBuffer());
  }
  expect(playSample("rifle", FLAT_MIX, 8, "combat")).toBe(true);
  expect(playSample("ui-order", FLAT_MIX, 6, "interface")).toBe(true);
  expect(sampleVoices()).toBe(2);

  audibleState.combat = false;
  const audio = new MatchAudio();
  audio.update({ started: true, paused: false, outcome: "playing" });

  expect(sampleVoices()).toBe(1);
  stopSampleVoices("interface");
  expect(sampleVoices()).toBe(0);
});

test("paused settings keep interface samples while combat samples stop", () => {
  vi.stubGlobal("document", { hidden: false });
  for (const path of [...SFX_FILES.cannon, ...SFX_FILES["ui-purchase"]]) {
    installSampleBuffer(path, fakeBuffer());
  }
  expect(playSample("cannon", FLAT_MIX, 9, "combat")).toBe(true);
  expect(playSample("ui-purchase", FLAT_MIX, 6, "interface")).toBe(true);
  expect(sampleVoices()).toBe(2);

  const audio = new MatchAudio();
  audio.update({
    started: true,
    paused: true,
    settingsOpen: true,
    outcome: "playing",
  });

  expect(sampleVoices()).toBe(1);
  stopSampleVoices();
  expect(sampleVoices()).toBe(0);
});
