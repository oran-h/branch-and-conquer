import type Phaser from "phaser";
import { CONSTRUCTIBLE_KINDS, UNIT_KINDS, UNIT_UPGRADES } from "@bac/content";
import { drawPortrait } from "../art/portraits";
import { $ } from "./dom";

/** Use the same canvas portraits as selection and the Almanac. */
export function showProductionPortraits(scene: Phaser.Scene): void {
  for (const kind of UNIT_KINDS)
    drawPortrait(
      scene,
      kind,
      0,
      $<HTMLCanvasElement>(`produce-portrait-${kind}`),
    );
  for (const kind of CONSTRUCTIBLE_KINDS)
    drawPortrait(
      scene,
      kind,
      0,
      $<HTMLCanvasElement>(`build-portrait-${kind}`),
    );
  drawPortrait(
    scene,
    "pontoon-bridgelayer",
    0,
    $<HTMLCanvasElement>("order-portrait-pontoon"),
  );
  for (const [upgrade, definition] of Object.entries(UNIT_UPGRADES))
    drawPortrait(
      scene,
      definition.appliesTo,
      0,
      $<HTMLCanvasElement>(`order-portrait-upgrade-${upgrade}`),
      true,
    );
}
