import { beforeEach, describe, expect, it } from "vitest";
import {
  Announcer,
  VOICE_LINES,
  type SpeechBackend,
  type VoiceLine,
} from "../../apps/web/src/voice/announcer";
import { browserSpeech } from "../../apps/web/src/voice/speech-backend";

/**
 * Records what would be said. Like SpeechSynthesis, cancelling ends the
 * current utterance (its `done` fires), and nothing ends on its own until
 * the test calls `finish`.
 */
class FakeSpeech implements SpeechBackend {
  said: { text: string; volume: number }[] = [];
  cancels = 0;
  private done: (() => void) | undefined;
  speak(text: string, volume: number, done: () => void): void {
    this.said.push({ text, volume });
    this.done = done;
  }
  cancel(): void {
    this.cancels++;
    this.finish();
  }
  finish(): void {
    const done = this.done;
    this.done = undefined;
    done?.();
  }
  get texts(): string[] {
    return this.said.map((s) => s.text);
  }
}

const text = (line: VoiceLine) => VOICE_LINES[line].text;

let now = 0;
let speech: FakeSpeech;
let announcer: Announcer;

beforeEach(() => {
  now = 0;
  speech = new FakeSpeech();
  announcer = new Announcer(speech, { now: () => now, maxSpeechMs: 8000 });
  announcer.configure(true, 0.8);
});

describe("voice lines", () => {
  it("says each line in the issue's words", () => {
    expect(
      (Object.keys(VOICE_LINES) as VoiceLine[]).map((line) => [
        line,
        VOICE_LINES[line].text,
      ]),
    ).toEqual([
      ["base-under-attack", "Our base is under attack!"],
      ["insufficient-funds", "Insufficient funds"],
      ["construction-complete", "Construction complete"],
      ["unit-ready", "Unit ready"],
    ]);
    for (const line of Object.keys(VOICE_LINES) as VoiceLine[]) {
      announcer.request(line);
      speech.finish();
    }
    expect(speech.texts).toEqual([
      "Our base is under attack!",
      "Insufficient funds",
      "Construction complete",
      "Unit ready",
    ]);
  });

  it("speaks at the master volume", () => {
    announcer.configure(true, 0.35);
    announcer.request("unit-ready");
    expect(speech.said).toEqual([{ text: "Unit ready", volume: 0.35 }]);
  });
});

describe("cooldowns and consolidation", () => {
  it("says 'Our base is under attack!' once, then not again for 15 seconds", () => {
    expect(announcer.request("base-under-attack")).toBe(true);
    speech.finish();
    now = 14_999;
    expect(announcer.request("base-under-attack")).toBe(false);
    now = 15_000;
    expect(announcer.request("base-under-attack")).toBe(true);
    expect(speech.texts).toEqual([
      text("base-under-attack"),
      text("base-under-attack"),
    ]);
  });

  it("says 'Insufficient funds' at most once every 2.5 seconds", () => {
    const heard: number[] = [];
    for (now = 0; now <= 6000; now += 250) {
      const before = speech.said.length;
      announcer.request("insufficient-funds");
      if (speech.said.length > before) heard.push(now);
      speech.finish();
    }
    expect(heard).toEqual([0, 2500, 5000]);
  });

  it("says 'Unit ready' once for several units finishing close together", () => {
    announcer.request("unit-ready");
    now = 400;
    announcer.request("unit-ready");
    speech.finish();
    now = 1900;
    announcer.request("unit-ready");
    expect(speech.texts).toEqual([text("unit-ready")]);
    expect(announcer.pending).toEqual([]);
    now = 2100;
    announcer.request("unit-ready");
    expect(speech.texts).toEqual([text("unit-ready"), text("unit-ready")]);
  });

  it("keeps one queued entry per line while another line is speaking", () => {
    announcer.request("construction-complete");
    announcer.request("unit-ready");
    now = 2500;
    announcer.request("unit-ready");
    expect(announcer.pending).toEqual(["unit-ready"]);
  });

  it("forgets cooldowns for a new match", () => {
    announcer.request("base-under-attack");
    announcer.reset();
    now = 1000;
    expect(announcer.request("base-under-attack")).toBe(true);
  });
});

describe("priority", () => {
  it("says waiting lines in priority order, oldest first among equals", () => {
    announcer.request("unit-ready");
    now = 100;
    announcer.request("construction-complete");
    now = 200;
    announcer.request("insufficient-funds");
    expect(announcer.pending).toEqual([
      "insufficient-funds",
      "construction-complete",
    ]);
    speech.finish();
    speech.finish();
    speech.finish();
    expect(speech.texts).toEqual([
      "Unit ready",
      "Insufficient funds",
      "Construction complete",
    ]);
  });

  it("lets 'Our base is under attack!' cut off a lower line and go first", () => {
    announcer.request("construction-complete");
    announcer.request("unit-ready");
    now = 300;
    announcer.request("base-under-attack");
    expect(speech.cancels).toBe(1);
    expect(announcer.current).toBe("base-under-attack");
    // The cut-off line is dropped, the waiting one still follows.
    speech.finish();
    expect(speech.texts).toEqual([
      "Construction complete",
      "Our base is under attack!",
      "Unit ready",
    ]);
  });

  it("never lets a lower line cut off another", () => {
    announcer.request("unit-ready");
    announcer.request("insufficient-funds");
    expect(speech.cancels).toBe(0);
    expect(announcer.current).toBe("unit-ready");
  });

  it("ignores a late end from an utterance that was cut off", () => {
    const late: (() => void)[] = [];
    const sticky: SpeechBackend = {
      speak: (t, v, done) => {
        speech.said.push({ text: t, volume: v });
        late.push(done);
      },
      cancel: () => speech.cancels++,
    };
    const a = new Announcer(sticky, { now: () => now });
    a.configure(true, 1);
    a.request("unit-ready");
    a.request("base-under-attack");
    a.request("construction-complete");
    late[0]!(); // the cancelled "Unit ready" reports its end afterwards
    expect(a.current).toBe("base-under-attack");
    expect(a.pending).toEqual(["construction-complete"]);
  });

  it("drops a line that waited too long to still be news", () => {
    announcer.request("unit-ready");
    now = 10;
    announcer.request("insufficient-funds");
    now = 1600; // over its 1.5 s limit while "Unit ready" is still playing
    speech.finish();
    expect(speech.texts).toEqual(["Unit ready"]);
  });
});

describe("stopping", () => {
  it("stops and clears on pause, and says nothing old after resuming", () => {
    announcer.request("construction-complete");
    announcer.request("unit-ready");
    announcer.configure(false, 0.8); // paused
    expect(speech.cancels).toBe(1);
    expect(announcer.current).toBeUndefined();
    expect(announcer.pending).toEqual([]);
    expect(announcer.request("insufficient-funds")).toBe(false);
    announcer.configure(true, 0.8);
    expect(speech.texts).toEqual(["Construction complete"]);
  });

  it("is silent at volume 0", () => {
    announcer.configure(true, 0);
    expect(announcer.request("base-under-attack")).toBe(false);
    expect(speech.said).toEqual([]);
  });

  it("moves on when the browser never reports the end of a line", () => {
    announcer.request("construction-complete");
    now = 500;
    announcer.request("insufficient-funds");
    now = 1000;
    announcer.configure(true, 0.8);
    expect(announcer.current).toBe("construction-complete");
    // Too late for the funds line, but the watchdog frees the speaker.
    now = 8000;
    announcer.request("unit-ready");
    expect(speech.cancels).toBe(1);
    expect(speech.texts).toEqual(["Construction complete", "Unit ready"]);
  });
});

describe("without speech", () => {
  it("does nothing, without errors, when there is no backend", () => {
    const silent = new Announcer(undefined, { now: () => now });
    expect(silent.available).toBe(false);
    expect(() => {
      silent.configure(true, 1);
      expect(silent.request("base-under-attack")).toBe(false);
      silent.stop();
      silent.reset();
    }).not.toThrow();
  });

  it("finds no browser backend when SpeechSynthesis is missing or blocked", () => {
    expect(browserSpeech({})).toBeUndefined();
    expect(
      browserSpeech({
        get speechSynthesis(): SpeechSynthesis {
          throw new Error("blocked");
        },
      }),
    ).toBeUndefined();
  });

  it("turns an engine error into a finished line", () => {
    let ended = 0;
    const backend = browserSpeech({
      speechSynthesis: {
        speak: () => {
          throw new Error("engine down");
        },
        cancel: () => {
          throw new Error("engine down");
        },
      } as unknown as SpeechSynthesis,
      SpeechSynthesisUtterance: class {
        constructor(readonly text: string) {}
      } as unknown as typeof SpeechSynthesisUtterance,
    })!;
    expect(() => backend.speak("Unit ready", 1, () => ended++)).not.toThrow();
    expect(ended).toBe(1);
    expect(() => backend.cancel()).not.toThrow();
  });
});
