import type Phaser from "phaser";
import { CONSTRUCTIBLE_KINDS, UNIT_KINDS } from "@bac/content";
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
}
