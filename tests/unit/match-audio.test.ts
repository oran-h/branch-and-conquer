import { afterEach, expect, test, vi } from "vitest";
import { MatchAudio } from "../../apps/web/src/soundscape/match-audio";
import { updateMusic } from "../../apps/web/src/music";
import { stopFiringSounds } from "../../apps/web/src/soundscape/weapon-player";
import { stopWorldCombatSounds } from "../../apps/web/src/soundscape/world-combat";
import { audible } from "../../apps/web/src/audio";

vi.mock("../../apps/web/src/audio", () => ({
  audible: vi.fn(() => true),
  registerSoundSamplePlayer: vi.fn(),
}));
vi.mock("../../apps/web/src/soundscape/register-samples", () => ({
  registerCombatSamples: vi.fn(),
}));
vi.mock("../../apps/web/src/music", async (original) => ({
  ...(await original<typeof import("../../apps/web/src/music")>()),
  updateMusic: vi.fn(),
}));
vi.mock("../../apps/web/src/soundscape/weapon-player", () => ({
  stopFiringSounds: vi.fn(),
}));
vi.mock("../../apps/web/src/soundscape/world-combat", () => ({
  stopWorldCombatSounds: vi.fn(),
}));
vi.mock("../../apps/web/src/soundscape/sample-bank", () => ({
  ensureSamplesLoaded: vi.fn(),
  stopSampleVoices: vi.fn(),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.mocked(audible).mockReturnValue(true);
});
const match = { started: true, paused: false, outcome: "playing" };

test("settings previews the constant recording while combat tails are stopped", () => {
  vi.stubGlobal("document", { hidden: false });
  const audio = new MatchAudio();
  audio.update(match);
  expect(updateMusic).toHaveBeenLastCalledWith("playing");
  audio.update({ ...match, paused: true, settingsOpen: true });
  expect(updateMusic).toHaveBeenLastCalledWith("playing");
  expect(stopFiringSounds).toHaveBeenCalledOnce();
  expect(stopWorldCombatSounds).toHaveBeenCalledOnce();
  audio.update({ ...match, paused: true });
  expect(updateMusic).toHaveBeenLastCalledWith("paused");
});

test("visibility suspension pauses the recording; result and reset rewind it", () => {
  vi.stubGlobal("document", { hidden: false });
  const audio = new MatchAudio();
  audio.update(match);
  audio.suspend();
  expect(updateMusic).toHaveBeenLastCalledWith("paused");
  expect(stopFiringSounds).toHaveBeenCalledOnce();
  expect(stopWorldCombatSounds).toHaveBeenCalledOnce();
  vi.mocked(audible).mockReturnValue(false);
  audio.update(match);
  expect(stopFiringSounds).toHaveBeenCalledTimes(2);
  expect(stopWorldCombatSounds).toHaveBeenCalledTimes(2);
  audio.update({ ...match, outcome: "won" });
  expect(updateMusic).toHaveBeenLastCalledWith("stopped");
  audio.reset();
  expect(stopFiringSounds).toHaveBeenCalledTimes(4);
  expect(stopWorldCombatSounds).toHaveBeenCalledTimes(4);
  expect(updateMusic).toHaveBeenLastCalledWith("stopped");
});
