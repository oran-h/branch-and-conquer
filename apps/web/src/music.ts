import { audible, channel } from "./audio";
import { MUSIC_TRACK } from "./soundscape/music-track";

/** "stopped" rewinds to the start of the loop; "paused" resumes where it left off. */
export type MusicMode = "playing" | "paused" | "stopped";

/** Decides what the music should do from the match's presentation state. */
export function musicMode(match: {
  started: boolean;
  paused: boolean;
  outcome: string;
  /** The settings dialog pauses the match, but music keeps playing so the player can hear volume changes. */
  settingsOpen?: boolean;
}): MusicMode {
  if (!match.started || match.outcome !== "playing") return "stopped";
  if (match.paused && !match.settingsOpen) return "paused";
  return "playing";
}

let mode: MusicMode = "stopped";
let recording: AudioBuffer | undefined;
let loading: Promise<void> | undefined;
let source: AudioBufferSourceNode | undefined;
let offset = 0;
let startedAt = 0;
let loadError: string | undefined;

function shouldPlay(): boolean {
  return (
    mode === "playing" &&
    audible("music") &&
    !(typeof document !== "undefined" && document.hidden)
  );
}

function position(): number {
  if (!recording) return 0;
  const elapsed = source
    ? Math.max(0, source.context.currentTime - startedAt)
    : 0;
  return (offset + elapsed) % recording.duration;
}

function halt(rewind: boolean): void {
  offset = rewind ? 0 : position();
  const old = source;
  source = undefined;
  if (!old) return;
  old.onended = null;
  old.stop();
  old.disconnect();
}

function start(output: NonNullable<ReturnType<typeof channel>>): void {
  if (source || !recording || !shouldPlay()) return;
  const node = output.context.createBufferSource();
  node.buffer = recording;
  node.loop = true;
  // Original decoded samples at unity gain: only the player's channel/master
  // controls scale the recording. No fades, normalization or combat modulation.
  node.connect(output.input);
  node.onended = () => {
    node.disconnect();
    if (source === node) source = undefined;
  };
  source = node;
  startedAt = output.context.currentTime;
  node.start(0, offset);
}

function load(output: NonNullable<ReturnType<typeof channel>>): void {
  if (loading || loadError) return;
  loading = fetch(`${import.meta.env.BASE_URL}${MUSIC_TRACK.path}`)
    .then((response) => {
      if (!response.ok) throw new Error(`Music HTTP ${response.status}`);
      return response.arrayBuffer();
    })
    .then((bytes) => output.context.decodeAudioData(bytes))
    .then((buffer) => {
      if (!Number.isFinite(buffer.duration) || buffer.duration <= 0)
        throw new Error("Empty music recording");
      recording = buffer;
      // A late download/decode cannot start music after pause/menu/result.
      start(output);
    })
    .catch((error) => {
      loadError = error instanceof Error ? error.message : String(error);
    })
    .finally(() => {
      loading = undefined;
    });
}

/** Runs one cached recording; pausing preserves its position, stopping rewinds. */
export function updateMusic(next: MusicMode): void {
  if (next === "stopped") {
    mode = next;
    halt(true);
    loadError = undefined;
    return;
  }
  if (mode !== next && next === "playing") loadError = undefined;
  mode = next;
  if (!shouldPlay()) {
    halt(false);
    return;
  }
  const output = channel("music");
  if (!output) return;
  if (recording) start(output);
  else load(output);
}

export const currentMusicMode = (): MusicMode => mode;
export const musicRunning = (): boolean => source !== undefined;
/** Read-only diagnostics, including the actual player-controlled playback position. */
export function musicStatus() {
  return {
    mode,
    running: !!source,
    loading: !!loading,
    position: position(),
    duration: recording?.duration ?? 0,
    sourceCount: source ? 1 : 0,
    sourceGain: 1,
    error: loadError,
  };
}
