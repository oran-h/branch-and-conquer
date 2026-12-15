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
const warhead = {
  hidden: true,
  style: {},
  getAnimations: () => [] as Animation[],
  animate: vi.fn(() => ({ onfinish: null, cancel: vi.fn() })),
};
const flash = {
  style: {
    opacity: "",
    backgroundColor: "",
    removeProperty(name: string) {
      if (name === "opacity") this.opacity = "";
      if (name === "backgroundColor") this.backgroundColor = "";
    },
  },
  getAnimations: () => [] as Animation[],
  animate: vi.fn(() => ({ onfinish: null, cancel: vi.fn() })),
};

vi.mock("../../apps/web/src/ui/dom", () => ({
  $: (id: string) => {
    if (id === "restart-nuke-layer") return layer;
    if (id === "restart-nuke-warhead") return warhead;
    if (id === "restart-nuke-flash") return flash;
    throw new Error(`unexpected id ${id}`);
  },
}));

const sound = vi.fn();
vi.mock("../../apps/web/src/audio", () => ({ sound }));

const matchState = { mode: "skirmish" as const };
const view = { state: matchState };
vi.mock("../../apps/web/src/game/session", () => ({ view }));

const matchMedia = vi.fn(() => ({
  matches: false,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));
vi.stubGlobal("matchMedia", matchMedia);
vi.stubGlobal("window", { matchMedia });

describe("playRestartNuke", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    layer.classList.classes.clear();
    warhead.hidden = true;
    flash.animate.mockClear();
    warhead.animate.mockClear();
    sound.mockClear();
  });

  afterEach(async () => {
    const { resetRestartNukeForTests } =
      await import("../../apps/web/src/ui/restart-nuke");
    resetRestartNukeForTests();
    vi.useRealTimers();
  });

  it("plays restart-blast and runs restart once", async () => {
    const { playRestartNuke, isRestartNukePending } =
      await import("../../apps/web/src/ui/restart-nuke");
    const restart = vi.fn();
    expect(isRestartNukePending()).toBe(false);
    playRestartNuke(restart);
    expect(isRestartNukePending()).toBe(true);
    expect(sound).toHaveBeenCalledWith("restart-blast");
    expect(flash.animate).toHaveBeenCalled();
    vi.advanceTimersByTime(3400);
    expect(restart).toHaveBeenCalledTimes(1);
  });
});
