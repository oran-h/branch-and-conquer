import type { SpeechBackend } from "./announcer";

interface SpeechScope {
  speechSynthesis?: SpeechSynthesis;
  SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
}

/**
 * The browser's SpeechSynthesis as a backend, or `undefined` when the browser
 * has none (or blocks it). Every call is guarded, so a broken speech engine
 * can only make the announcer silent, never raise an error in the game.
 */
export function browserSpeech(
  scope: SpeechScope = globalThis as SpeechScope,
): SpeechBackend | undefined {
  let synth: SpeechSynthesis | undefined;
  let Utterance: typeof SpeechSynthesisUtterance | undefined;
  try {
    synth = scope.speechSynthesis;
    Utterance = scope.SpeechSynthesisUtterance;
  } catch {
    return undefined;
  }
  if (!synth || typeof Utterance !== "function") return undefined;
  const engine = synth;
  const Speech = Utterance;
  return {
    speak(text, volume, done) {
      try {
        const utterance = new Speech(text);
        utterance.lang = "en-US";
        utterance.volume = volume;
        utterance.rate = 1.05;
        utterance.onend = done;
        utterance.onerror = done;
        engine.speak(utterance);
      } catch {
        done();
      }
    },
    cancel() {
      try {
        engine.cancel();
      } catch {
        // Nothing is playing that we could stop.
      }
    },
  };
}
