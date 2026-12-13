import { expect, test } from "vitest";
import {
  SOUND_SAMPLE,
  destructionFamily,
  weaponFamily,
} from "../../apps/web/src/soundscape/sample-catalog";

test.each([
  ["soldier", "rifle"],
  ["machine-gunner", "mg"],
  ["tank", "cannon"],
  ["artillery", "artillery"],
  ["rpg-soldier", "rocket"],
  ["harvester", undefined],
] as const)("%s maps to %s weapon family", (kind, family) => {
  expect(weaponFamily(kind)).toBe(family);
});

test.each([
  ["infantry", "explode-small"],
  ["vehicle", "explode-medium"],
  ["building", "explode-large"],
] as const)("%s destruction uses %s", (klass, family) => {
  expect(destructionFamily(klass)).toBe(family);
});

test.each([
  ["order", "ui-order"],
  ["purchase", "ui-purchase"],
  ["deploy", "ui-deploy"],
  ["cancel", "ui-cancel"],
  ["error", "ui-error"],
  ["produced", "ui-produced"],
  ["attack-alert", "ui-alert"],
  ["loss-alert", "ui-loss"],
  ["shot", "rifle"],
  ["heavy-shot", "cannon"],
  ["destroyed", "explode-medium"],
  ["storm", "explode-large"],
] as const)("%s cue maps to %s sample", (kind, family) => {
  expect(SOUND_SAMPLE[kind]?.family).toBe(family);
});
