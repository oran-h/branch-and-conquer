import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type MockAnimation = {
  onfinish: (() => void) | null;
  playState: string;
  finish: () => void;
  cancel: ReturnType<typeof vi.fn>;
};

const overlay = {
  style: {
    opacity: "",
    removeProperty(name: string) {
      if (name === "opacity") this.opacity = "";
    },
  },
  classList: {
    classes: new Set<string>(),
    add(...names: string[]) {
      names.forEach((n) => this.classes.add(n));
    },
    remove(...names: string[]) {
      names.forEach((n) => this.classes.delete(n));
    },
  },
  setAttribute: vi.fn(),
  getBoundingClientRect: () => ({ x: 0, y: 0, width: 1, height: 1 }),
  getAnimations: () => [] as Animation[],
  animate: vi.fn(),
};

let lastFadeIn: MockAnimation | null = null;
let lastFadeOut: MockAnimation | null = null;

function makeAnim(targetOpacity: number): MockAnimation {
  const anim: MockAnimation = {
    onfinish: null,
    playState: "running",
    cancel: vi.fn(),
    finish() {
      this.playState = "finished";
      this.onfinish?.();
    },
  };
  if (targetOpacity === 1) lastFadeIn = anim;
  else lastFadeOut = anim;
  return anim;
}

vi.mock("../../apps/web/src/ui/dom", () => ({
  $: () => overlay,
}));

vi.mock("../../apps/web/src/audio", () => ({
  sound: vi.fn(),
}));

vi.mock("../../apps/web/src/game/session", () => ({
  view: { state: { tick: 0 } },
}));

import { sound } from "../../apps/web/src/audio";
import { view } from "../../apps/web/src/game/session";
import {
  isRestartFlashPending,
  playRestartFlash,
  resetRestartFlashForTests,
} from "../../apps/web/src/ui/restart-flash";

let rafQueue: FrameRequestCallback[] = [];

beforeEach(() => {
  overlay.classList.classes.clear();
  overlay.classList.classes.add("restart-flash--hidden");
  lastFadeIn = null;
  lastFadeOut = null;
  rafQueue = [];
  overlay.animate.mockImplementation(
    (keyframes: { opacity?: number | null }[]) => {
      const end = keyframes[keyframes.length - 1]?.opacity ?? 0;
      return makeAnim(end);
    },
  );
  const matchMedia = vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
  }));
  vi.stubGlobal("matchMedia", matchMedia);
  vi.stubGlobal("window", { matchMedia });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "getComputedStyle",
    vi.fn(() => ({ opacity: "0.5" })),
  );
  view.state = { tick: 0 } as (typeof view)["state"];
});

afterEach(() => {
  vi.useRealTimers();
  resetRestartFlashForTests();
  vi.unstubAllGlobals();
});

function flushRaf(): void {
  while (rafQueue.length > 0) {
    const queue = rafQueue.splice(0);
    queue.forEach((cb) => cb(0));
  }
}

function completeFlashCycle(): void {
  lastFadeIn?.finish();
  flushRaf();
  lastFadeOut?.finish();
}

describe("playRestartFlash lifecycle", () => {
  it("runs restart exactly once and ignores a second flash while pending", () => {
    let restarts = 0;
    playRestartFlash(() => {
      restarts += 1;
    });
    flushRaf();
    expect(isRestartFlashPending()).toBe(true);
    playRestartFlash(() => {
      restarts += 1;
    });
    expect(lastFadeIn).not.toBeNull();
    lastFadeIn!.finish();
    flushRaf();
    expect(restarts).toBe(1);
    lastFadeOut!.finish();
    expect(restarts).toBe(1);
    expect(isRestartFlashPending()).toBe(false);
  });

  it("restarts immediately and still plays sound under prefers-reduced-motion", () => {
    const matchMedia = vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
    }));
    vi.stubGlobal("matchMedia", matchMedia);
    vi.stubGlobal("window", { matchMedia });
    let restarts = 0;
    playRestartFlash(() => {
      restarts += 1;
    });
    expect(restarts).toBe(1);
    expect(sound).toHaveBeenCalledWith("restart-blast");
    expect(isRestartFlashPending()).toBe(false);
  });

  it("completes a second flash after the first safety fallback", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let restarts = 0;
    const restart = () => {
      restarts += 1;
    };
    playRestartFlash(restart);
    flushRaf();
    vi.advanceTimersByTime(1300);
    expect(restarts).toBe(1);
    expect(isRestartFlashPending()).toBe(false);

    playRestartFlash(restart);
    flushRaf();
    completeFlashCycle();
    flushRaf();
    expect(restarts).toBe(2);
    expect(isRestartFlashPending()).toBe(false);
  });

  it("uses fade-in then fade-out animations without cutting off fade-out", () => {
    let restarts = 0;
    playRestartFlash(() => {
      restarts += 1;
    });
    flushRaf();
    lastFadeIn?.finish();
    flushRaf();
    expect(restarts).toBe(1);
    expect(overlay.classList.classes.has("fade-out")).toBe(true);
    lastFadeOut?.finish();
    expect(isRestartFlashPending()).toBe(false);
  });

  it("ignores a stale fade-in finish from an earlier run", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let restarts = 0;
    const restart = () => {
      restarts += 1;
    };
    playRestartFlash(restart);
    flushRaf();
    const stale = lastFadeIn;
    vi.advanceTimersByTime(1300);
    expect(restarts).toBe(1);

    playRestartFlash(restart);
    flushRaf();
    stale?.finish();
    lastFadeIn?.finish();
    flushRaf();
    expect(restarts).toBe(2);
  });
});
