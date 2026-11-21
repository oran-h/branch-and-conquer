import { expect, it } from "vitest";
import { carriedCrystals } from "../../apps/web/src/rendering/harvester-cargo";

it("keeps even the last small gather visible and reserves the full pile for a full hold", () => {
  expect(carriedCrystals(0)).toBeNull();
  const low = carriedCrystals(1)!;
  const medium = carriedCrystals(50)!;
  const full = carriedCrystals(100)!;
  expect(carriedCrystals(49)).toEqual(low);
  expect(carriedCrystals(99)).toEqual(medium);
  expect(new Set([low.frame, medium.frame, full.frame]).size).toBe(3);
});

it("scales the load stages to a Heavy Harvester's larger hold", () => {
  const low = carriedCrystals(1)!,
    medium = carriedCrystals(50)!,
    full = carriedCrystals(100)!;
  expect(carriedCrystals(100, 300)).toEqual(low);
  expect(carriedCrystals(150, 300)).toEqual(medium);
  expect(carriedCrystals(299, 300)).toEqual(medium);
  expect(carriedCrystals(300, 300)).toEqual(full);
});
