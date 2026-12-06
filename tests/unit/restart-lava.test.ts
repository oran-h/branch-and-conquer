import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const layer = {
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
};
const spread = {
  style: {
    transform: "",
    opacity: "",
    removeProperty(name: string) {
      if (name === "transform") this.transform = "";
      if (name === "opacity") this.opacity = "";
    },
  },
  getAnimations: () => [] as Animation[],
  animate: vi.fn(() => ({ onfinish: null, cancel: vi.fn() })),
};
const wash = {
  style: {
    opacity: "",
    removeProperty(name: string) {
      if (name === "opacity") this.opacity = "";
    },
  },
  getAnimations: () => [] as Animation[],
  animate: vi.fn(() => ({ onfinish: null, cancel: vi.fn() })),
};

vi.mock("../../apps/web/src/ui/dom", () => ({
  $: (id: string) => {
    if (id === "restart-lava-layer") return layer;
    if (id === "restart-lava-spread") return spread;
    if (id === "restart-lava-wash") return wash;
    throw new Error(`unexpected id ${id}`);
  },
}));

const sound = vi.fn();
vi.mock("../../apps/web/src/audio", () => ({ sound }));

const matchState = { mode: "skirmish" as string, tick: 0 };
const view = { state: matchState };
vi.mock("../../apps/web/src/game/session", () => ({ view }));

const matchMedia = vi.fn(() => ({
  matches: false,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));
vi.stubGlobal("matchMedia", matchMedia);
vi.stubGlobal("window", { matchMedia });

describe("playRestartLava", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    spread.animate.mockClear();
    wash.animate.mockClear();
    sound.mockClear();
  });

  afterEach(async () => {
    const { resetRestartLavaForTests } =
      await import("../../apps/web/src/ui/restart-lava");
    resetRestartLavaForTests();
    vi.useRealTimers();
  });

  it("plays lava audio and runs restart once", async () => {
    const { playRestartLava, isRestartLavaPending } =
      await import("../../apps/web/src/ui/restart-lava");
    const restart = vi.fn();
    playRestartLava(restart);
    expect(isRestartLavaPending()).toBe(true);
    expect(sound).toHaveBeenCalledWith("restart-lava");
    expect(spread.animate).toHaveBeenCalled();
    vi.advanceTimersByTime(5100);
    expect(sound).toHaveBeenCalledWith("restart-blast");
    expect(restart).toHaveBeenCalledTimes(1);
  });
});
