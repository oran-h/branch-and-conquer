import { beforeEach, expect, test, vi } from "vitest";
import { createGame, submitCommand } from "../../packages/simulation/src";
import { sound } from "../../apps/web/src/audio";
import { issue, view } from "../../apps/web/src/game/session";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));
vi.mock("../../packages/simulation/src", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../packages/simulation/src")>()),
  submitCommand: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  view.state = createGame();
  view.started = true;
  view.paused = false;
});

test("routes accepted actions to one appropriate sound and preserves the purchase cue", () => {
  vi.mocked(submitCommand).mockReturnValue({ ok: true });
  expect(
    issue({ type: "build", buildingKind: "turret", tileX: 10, tileY: 10 }),
  ).toBe(true);
  expect(sound).toHaveBeenLastCalledWith("deploy");
  expect(issue({ type: "produce", headquartersId: 1, kind: "soldier" })).toBe(
    true,
  );
  expect(sound).toHaveBeenLastCalledWith("purchase");
  expect(issue({ type: "cancel", headquartersId: 1 })).toBe(true);
  expect(sound).toHaveBeenLastCalledWith("cancel");
  expect(sound).toHaveBeenCalledTimes(3);
});

test("a rejected command plays only an error, and unavailable sessions stay silent", () => {
  vi.mocked(submitCommand).mockReturnValue({
    ok: false,
    reason: "Invalid site",
  });
  expect(
    issue({ type: "build", buildingKind: "turret", tileX: -1, tileY: 0 }),
  ).toBe(false);
  expect(view.message).toBe("Invalid site");
  expect(sound).toHaveBeenCalledOnce();
  expect(sound).toHaveBeenCalledWith("error");
  view.paused = true;
  expect(issue({ type: "cancel", headquartersId: 1 })).toBe(false);
  expect(sound).toHaveBeenCalledOnce();
});
