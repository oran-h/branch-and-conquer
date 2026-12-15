import { describe, expect, it } from "vitest";
import { toggleSelectedUnit } from "../../apps/web/src/input/selection-toggle";

describe("Shift-click unit selection toggle", () => {
  it("adds an unselected unit", () => {
    expect(toggleSelectedUnit([3, 4], 5)).toEqual([3, 4, 5]);
  });

  it("removes an already selected unit", () => {
    expect(toggleSelectedUnit([3, 4, 5], 4)).toEqual([3, 5]);
  });

  it("allows removing the last selected unit", () => {
    expect(toggleSelectedUnit([3], 3)).toEqual([]);
  });

  it("restores a removed unit when toggled again", () => {
    const afterRemoval = toggleSelectedUnit([3, 4, 5], 4);
    expect(toggleSelectedUnit(afterRemoval, 4)).toEqual([3, 5, 4]);
  });

  it("does not introduce duplicate IDs", () => {
    expect(toggleSelectedUnit([3, 3, 4], 5)).toEqual([3, 4, 5]);
    expect(toggleSelectedUnit([3, 3, 4], 3)).toEqual([4]);
  });

  it("does not mutate the original selection", () => {
    const selected = [3, 4, 5];
    toggleSelectedUnit(selected, 4);
    expect(selected).toEqual([3, 4, 5]);
  });
});
