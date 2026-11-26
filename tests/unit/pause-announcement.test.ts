import { describe, expect, it } from "vitest";
import type { GameState } from "../../packages/shared/src";
import {
  PAUSED_ANNOUNCEMENT,
  PauseAnnouncer,
  RESUMED_ANNOUNCEMENT,
  setStatus,
} from "../../apps/web/src/ui/pause-announcement";

// The announcer compares states by identity only, so any object stands in.
const match = () => ({}) as GameState;

describe("PauseAnnouncer (#566)", () => {
  it("announces each pause and resume once, and nothing on unchanged frames", () => {
    const a = new PauseAnnouncer();
    const state = match();
    const said: (string | undefined)[] = [];
    // First frame, three running frames, three paused, two resumed.
    for (const paused of [false, false, false, true, true, true, false, false])
      said.push(a.next(state, paused, true));
    expect(said.filter(Boolean)).toEqual([
      PAUSED_ANNOUNCEMENT,
      RESUMED_ANNOUNCEMENT,
    ]);
    expect(said[3]).toBe(PAUSED_ANNOUNCEMENT);
    expect(said[6]).toBe(RESUMED_ANNOUNCEMENT);
  });

  it("says nothing when a new match, restart, save or replay replaces the state", () => {
    const a = new PauseAnnouncer();
    a.next(match(), false, true);
    // A saved match loads paused, with its own "Press Space to resume" text.
    const loaded = match();
    expect(a.next(loaded, true, true)).toBeUndefined();
    expect(a.next(loaded, true, true)).toBeUndefined();
    // Resuming that match is a real resume.
    expect(a.next(loaded, false, true)).toBe(RESUMED_ANNOUNCEMENT);
    // A restart from the pause menu starts a new, running match.
    a.next(loaded, true, true);
    expect(a.next(match(), false, true)).toBeUndefined();
  });

  it("does not call a banner hidden by the result or a replay a resume", () => {
    const a = new PauseAnnouncer();
    const state = match();
    a.next(state, false, true);
    expect(a.next(state, true, true)).toBe(PAUSED_ANNOUNCEMENT);
    expect(a.next(state, false, false)).toBeUndefined();
  });
});

describe("setStatus (#566)", () => {
  it("writes the status only when its text changes", () => {
    let writes = 0;
    let text = "Ready.";
    const element = {
      get textContent() {
        return text;
      },
      set textContent(value: string) {
        writes++;
        text = value;
      },
    } as unknown as HTMLElement;
    setStatus(element, "Ready.");
    setStatus(element, "Ready.");
    expect(writes).toBe(0);
    setStatus(element, PAUSED_ANNOUNCEMENT);
    setStatus(element, PAUSED_ANNOUNCEMENT);
    expect(writes).toBe(1);
    expect(text).toBe(PAUSED_ANNOUNCEMENT);
  });
});
