import { afterEach, expect, test, vi } from "vitest";
import { audible, channel } from "../../apps/web/src/audio";
import {
  explosionVoices,
  impactVoices,
  MAX_EXPLOSION_VOICES,
  MAX_IMPACT_VOICES,
  playDestructionSound,
  playImpactSound,
  stopWorldCombatSounds,
} from "../../apps/web/src/soundscape/world-combat";

vi.mock("../../apps/web/src/audio", () => ({
  audible: vi.fn(() => true),
  channel: vi.fn(),
}));
vi.mock("../../apps/web/src/soundscape/synth", () => ({
  synthesize: vi.fn(() => ({ stop: vi.fn() })),
}));

afterEach(() => {
  stopWorldCombatSounds();
  vi.clearAllMocks();
  vi.mocked(audible).mockReturnValue(true);
});

function clock() {
  const context = {
    currentTime: 0,
    createStereoPanner: () => {
      const node = {
        pan: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      return node as unknown as StereoPannerNode;
    },
  } as unknown as AudioContext;
  vi.mocked(channel).mockReturnValue({ context, input: {} as AudioNode });
  return context;
}

test("near building explosions outrank distant infantry when the pool is full", () => {
  clock();
  for (let i = 0; i < MAX_EXPLOSION_VOICES; i++)
    expect(playDestructionSound("soldier", { gain: 0.1, pan: 0 })).toBe(true);
  expect(explosionVoices()).toBe(MAX_EXPLOSION_VOICES);
  expect(playDestructionSound("soldier", { gain: 0.08, pan: 0 })).toBe(false);
  expect(playDestructionSound("headquarters", { gain: 1, pan: 0 })).toBe(true);
  expect(explosionVoices()).toBe(MAX_EXPLOSION_VOICES);
});

test("impacts stay in their own bounded pool", () => {
  clock();
  for (let i = 0; i < 12; i++) playImpactSound(false, { gain: 1, pan: 0 });
  expect(impactVoices()).toBe(MAX_IMPACT_VOICES);
});

test("mute and cleanup release world combat voices", () => {
  clock();
  playDestructionSound("tank", { gain: 1, pan: 0 });
  expect(explosionVoices()).toBe(1);
  vi.mocked(audible).mockReturnValue(false);
  expect(playDestructionSound("tank", { gain: 1, pan: 0 })).toBe(false);
  stopWorldCombatSounds();
  expect(explosionVoices()).toBe(0);
});
