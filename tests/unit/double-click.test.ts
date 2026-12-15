import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));
vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/build-info", () => ({
  BUILD_INFO: { version: "test", revision: "test" },
  BUILD_LABEL: "test",
  REPOSITORY_URL: "https://example.test",
}));
import {
  resetSelection,
  setSelection,
  view,
} from "../../apps/web/src/game/session";
import {
  DOUBLE_CLICK_MS,
  completesDoubleClick,
  rememberUnitClick,
} from "../../apps/web/src/input/double-click";

afterEach(() => {
  resetSelection();
});

describe("double-click selection memory (#527, #565)", () => {
  const first = rememberUnitClick(3, 1000, 1);

  it("completes when the same unit is clicked again with its selection version intact", () => {
    expect(completesDoubleClick(first, 3, 1100, 1)).toBe(true);
  });

  it("accepts the last instant of the window and rejects the next one", () => {
    expect(completesDoubleClick(first, 3, 1000 + DOUBLE_CLICK_MS, 1)).toBe(
      true,
    );
    expect(completesDoubleClick(first, 3, 1000 + DOUBLE_CLICK_MS + 1, 1)).toBe(
      false,
    );
  });

  it("does not complete after selection version changes from Escape or another selection", () => {
    expect(completesDoubleClick(first, 3, 1100, 2)).toBe(false);
    expect(completesDoubleClick(first, 3, 1100, 3)).toBe(false);
  });

  it("does not complete for another unit or without a first click", () => {
    expect(completesDoubleClick(first, 4, 1100, 1)).toBe(false);
    expect(completesDoubleClick(null, 3, 1100, 1)).toBe(false);
  });

  it("does not complete after clear-and-restore of the same single unit", () => {
    setSelection([3]);
    const clicked = rememberUnitClick(3, 1000, view.selectionVersion);

    setSelection([]);
    setSelection([3]);

    expect(completesDoubleClick(clicked, 3, 1100, view.selectionVersion)).toBe(
      false,
    );
  });
});
