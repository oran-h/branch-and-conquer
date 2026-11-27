import { expect, test } from "vitest";
import { DEFINITIONS } from "../../packages/content/src/index";
import { armorText } from "../../apps/web/src/ui/damage-class-text";

test("the selection panel names each side's armor for a Tank only (#633)", () => {
  expect(armorText(DEFINITIONS.tank)).toBe(
    "Heavy armor (front 75% · sides 100% · rear 150%)",
  );
  expect(armorText(DEFINITIONS.soldier)).toBe("Light armor");
});
