import { describe, expect, it } from "vitest";
import {
  DOUBLE_CLICK_MS,
  completesDoubleClick,
  rememberUnitClick,
} from "../../apps/web/src/input/double-click";

describe("double-click selection memory (#527)", () => {
  const first = rememberUnitClick(3, 1000, [3]);

  it("completes when the same unit is clicked again with its selection intact", () => {
    expect(completesDoubleClick(first, 3, 1100, [3])).toBe(true);
  });

  it("accepts the last instant of the window and rejects the next one", () => {
    expect(completesDoubleClick(first, 3, 1000 + DOUBLE_CLICK_MS, [3])).toBe(
      true,
    );
    expect(
      completesDoubleClick(first, 3, 1000 + DOUBLE_CLICK_MS + 1, [3]),
    ).toBe(false);
  });

  it("does not complete after Escape cleared the selection", () => {
    expect(completesDoubleClick(first, 3, 1100, [])).toBe(false);
  });

  it("does not complete after another selection replaced it without a click", () => {
    expect(completesDoubleClick(first, 3, 1100, [4, 5])).toBe(false);
    expect(completesDoubleClick(first, 3, 1100, [3, 4])).toBe(false);
  });

  it("does not complete for another unit or without a first click", () => {
    expect(completesDoubleClick(first, 4, 1100, [3])).toBe(false);
    expect(completesDoubleClick(null, 3, 1100, [3])).toBe(false);
  });

  it("keeps working after a Shift-click added to an existing selection", () => {
    const added = rememberUnitClick(3, 1000, [7, 3]);
    expect(completesDoubleClick(added, 3, 1100, [7, 3])).toBe(true);
  });

  it("is not changed by later edits to the array it was built from", () => {
    const selection = [3];
    const remembered = rememberUnitClick(3, 1000, selection);
    selection.push(9);
    expect(completesDoubleClick(remembered, 3, 1100, [3])).toBe(true);
  });
});
