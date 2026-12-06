/**
 * Spoken announcements for the human player (#337). Browser presentation
 * only: nothing here reads or changes the game state, and the timing uses
 * real time because speech is heard in real time (a sped-up or synthetic
 * match must not pile up lines).
 */

/** Everything the announcer can say. */
export type VoiceLine =
  | "base-under-attack"
  | "insufficient-funds"
  | "construction-complete"
  | "unit-ready";

export interface VoiceLineRule {
  text: string;
  /** Higher is said first. */
  priority: number;
  /**
   * After a request is accepted, further requests for the same line are
   * ignored for this long. This is also how events close together are
   * consolidated into one line.
   */
  cooldownMs: number;
  /** A queued line not started within this long is dropped as out of date. */
  maxWaitMs: number;
  /** Whether it cuts off a lower-priority line that is being spoken. */
  interrupts: boolean;
}

export const VOICE_LINES: Readonly<Record<VoiceLine, VoiceLineRule>> = {
  "base-under-attack": {
    text: "Our base is under attack!",
    priority: 3,
    cooldownMs: 15_000,
    maxWaitMs: 3_000,
    interrupts: true,
  },
  "insufficient-funds": {
    text: "Insufficient funds",
    priority: 2,
    cooldownMs: 2_500,
    // Feedback to a click is only useful right away.
    maxWaitMs: 1_500,
    interrupts: false,
  },
  "construction-complete": {
    text: "Construction complete",
    priority: 1,
    cooldownMs: 1_500,
    maxWaitMs: 6_000,
    interrupts: false,
  },
  "unit-ready": {
    text: "Unit ready",
    priority: 0,
    cooldownMs: 2_000,
    maxWaitMs: 4_000,
    interrupts: false,
  },
};

/**
 * What actually produces sound. The browser uses SpeechSynthesis
 * (`speech-backend.ts`); tests pass a fake.
 */
export interface SpeechBackend {
  /**
   * Starts saying `text` at `volume` (0–1). `done` is called once when it
   * finishes, fails or is cancelled; the announcer ignores late calls.
   */
  speak(text: string, volume: number, done: () => void): void;
  /** Stops the current utterance and anything the backend has queued. */
  cancel(): void;
}

export interface AnnouncerOptions {
  /** Milliseconds; `performance.now()` by default. */
  now?: () => number;
  /**
   * Some browsers never report the end of an utterance. After this long the
   * announcer cancels it and moves on.
   */
  maxSpeechMs?: number;
}

interface Queued {
  line: VoiceLine;
  at: number;
}

interface Speaking {
  line: VoiceLine;
  started: number;
  generation: number;
}

/**
 * A small priority queue of voice lines with per-line cooldowns. At most one
 * entry per line waits at a time, and only one line is spoken at a time.
 * Without a backend (no SpeechSynthesis) every request is ignored.
 */
export class Announcer {
  private readonly now: () => number;
  private readonly maxSpeechMs: number;
  private queue: Queued[] = [];
  private speaking: Speaking | undefined;
  private readonly accepted = new Map<VoiceLine, number>();
  private generation = 0;
  private enabled = false;
  private volume = 1;

  constructor(
    private readonly backend: SpeechBackend | undefined,
    options: AnnouncerOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.maxSpeechMs = options.maxSpeechMs ?? 8_000;
  }

  /** Whether a backend exists, so lines can be heard at all. */
  get available(): boolean {
    return this.backend !== undefined;
  }

  /** The line being spoken, if any. */
  get current(): VoiceLine | undefined {
    return this.speaking?.line;
  }

  /** Lines waiting, highest priority first. */
  get pending(): VoiceLine[] {
    return this.ordered().map((q) => q.line);
  }

  /**
   * Applies the player's settings and the match state. Turning it off (sound
   * or voice off, volume 0, paused, not in a match) stops speech and clears
   * the queue. Also drives the stuck-utterance watchdog, so call it regularly.
   */
  configure(enabled: boolean, volume: number): void {
    const level = Number.isFinite(volume)
      ? Math.min(1, Math.max(0, volume))
      : 0;
    const on = enabled && level > 0;
    if (this.enabled && !on) this.stop();
    this.enabled = on;
    this.volume = level;
    this.pump();
  }

  /** Asks for `line`; returns whether it was accepted (not on cooldown). */
  request(line: VoiceLine): boolean {
    if (!this.backend || !this.enabled) return false;
    const now = this.now();
    const rule = VOICE_LINES[line];
    const last = this.accepted.get(line);
    if (last !== undefined && now - last < rule.cooldownMs) return false;
    this.accepted.set(line, now);
    const waiting = this.queue.find((q) => q.line === line);
    if (waiting) waiting.at = now;
    else this.queue.push({ line, at: now });
    if (
      rule.interrupts &&
      this.speaking &&
      VOICE_LINES[this.speaking.line].priority < rule.priority
    )
      this.silence();
    this.pump();
    return true;
  }

  /** Stops speaking and drops everything queued; cooldowns are kept. */
  stop(): void {
    this.queue = [];
    this.silence();
  }

  /** A new match: stop, and forget cooldowns. */
  reset(): void {
    this.stop();
    this.accepted.clear();
  }

  private silence(): void {
    this.generation++;
    if (!this.speaking) return;
    this.speaking = undefined;
    this.backend?.cancel();
  }

  private ordered(): Queued[] {
    return [...this.queue].sort(
      (a, b) =>
        VOICE_LINES[b.line].priority - VOICE_LINES[a.line].priority ||
        a.at - b.at,
    );
  }

  private pump(): void {
    if (!this.backend || !this.enabled) return;
    const now = this.now();
    if (this.speaking && now - this.speaking.started >= this.maxSpeechMs)
      this.silence();
    if (this.speaking) return;
    this.queue = this.queue.filter(
      (q) => now - q.at <= VOICE_LINES[q.line].maxWaitMs,
    );
    const next = this.ordered()[0];
    if (!next) return;
    this.queue = this.queue.filter((q) => q !== next);
    const generation = ++this.generation;
    this.speaking = { line: next.line, started: now, generation };
    this.backend.speak(VOICE_LINES[next.line].text, this.volume, () =>
      this.finished(generation),
    );
  }

  private finished(generation: number): void {
    if (this.speaking?.generation !== generation) return;
    this.speaking = undefined;
    this.pump();
  }
}
