import { expect, test } from "vitest";
import { destructionClassFor } from "../../apps/web/src/soundscape/destruction-profiles";

test.each([
  ["soldier", "infantry"],
  ["machine-gunner", "infantry"],
  ["attack-dog", "infantry"],
  ["tank", "vehicle"],
  ["harvester", "vehicle"],
  ["warship", "vehicle"],
  ["headquarters", "building"],
  ["turret", "building"],
  ["refinery", "building"],
] as const)("%s maps to %s destruction", (kind, klass) => {
  expect(destructionClassFor(kind)).toBe(klass);
});

test("unknown kind falls back to vehicle", () => {
  expect(destructionClassFor(undefined)).toBe("vehicle");
});
