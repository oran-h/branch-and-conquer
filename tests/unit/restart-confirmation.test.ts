import { afterEach, describe, expect, it, vi } from "vitest";

const view = {
  practice: false,
  state: { mode: "skirmish" as string, tick: 0 },
  paused: true,
};

vi.mock("../../apps/web/src/game/session", () => ({ view }));

describe("dramaticSkirmishRestartEligible", () => {
  afterEach(() => {
    view.practice = false;
    view.state.mode = "skirmish";
  });

  it("allows ordinary skirmish", async () => {
    const { dramaticSkirmishRestartEligible } =
      await import("../../apps/web/src/ui/restart-confirmation");
    expect(dramaticSkirmishRestartEligible()).toBe(true);
  });

  it("refuses tutorial and practice sessions", async () => {
    const { dramaticSkirmishRestartEligible } =
      await import("../../apps/web/src/ui/restart-confirmation");
    view.practice = true;
    expect(dramaticSkirmishRestartEligible()).toBe(false);
  });

  it("refuses non-skirmish modes", async () => {
    const { dramaticSkirmishRestartEligible } =
      await import("../../apps/web/src/ui/restart-confirmation");
    for (const mode of ["naval", "survival", "laboratory"] as const) {
      view.state.mode = mode;
      expect(dramaticSkirmishRestartEligible()).toBe(false);
    }
  });
});
