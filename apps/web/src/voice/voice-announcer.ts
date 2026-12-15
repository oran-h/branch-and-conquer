import type { GameState } from "@bac/shared";
import { eventFeed } from "../game/event-feed";
import { onRefusal, view } from "../game/session";
import { settings } from "../settings";
import { Announcer, type VoiceLine } from "./announcer";
import { browserSpeech } from "./speech-backend";
import { VoiceCues, cueForFeedLine, cueForRejection } from "./voice-cues";

/** The player's announcer; silent where the browser has no SpeechSynthesis. */
export const voiceAnnouncer = new Announcer(browserSpeech());
const cues = new VoiceCues();

/** `DamageObserver.hit` for player 0 (MatchLoop). */
export function voiceHit(victim: Parameters<VoiceCues["hit"]>[0]): void {
  cues.hit(victim);
}

/**
 * Requests a line after applying the current settings and match state, since
 * events arrive from the tick loop and input handlers, between timer updates.
 */
function announce(line: VoiceLine | undefined): void {
  if (!line || !voiceAnnouncer.available) return;
  updateVoice();
  voiceAnnouncer.request(line);
}

/** After each simulation tick, with `observe(state, 0)` (MatchLoop). */
export function voiceTick(seen: Readonly<GameState>): void {
  for (const line of cues.record(seen)) announce(line);
}

/** A new match, restart or return to the menu: silence and forget. */
export function resetVoice(): void {
  cues.reset();
  voiceAnnouncer.reset();
}

/**
 * Whether lines may be heard now: Sound and Voice announcer on, a match
 * the player is playing (not a replay or the combat laboratory), not paused
 * or ended, and the page visible.
 */
function audible(): boolean {
  const current = settings();
  return (
    current.sound &&
    current.voiceAnnouncer &&
    view.started &&
    !view.paused &&
    // A replay is watched, not played, and so is the combat laboratory,
    // whose squads are not the player's own.
    !view.replay &&
    view.state.mode !== "laboratory" &&
    view.state.outcome === "playing" &&
    globalThis.document?.hidden !== true
  );
}

/**
 * Follows settings and the match state; call it regularly (the interface
 * timer). Pausing, muting or leaving the match stops speech and clears what
 * is queued within one call.
 */
export function updateVoice(): void {
  voiceAnnouncer.configure(audible(), settings().volume / 100);
}

/** Connects the announcer to the event feed and refused actions. */
export function bindVoiceAnnouncer(): () => void {
  const stops = [
    eventFeed.subscribe((line) => announce(cueForFeedLine(line))),
    onRefusal((reason) => announce(cueForRejection(reason))),
  ];
  updateVoice();
  return () => stops.forEach((stop) => stop());
}
