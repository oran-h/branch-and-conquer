import type Phaser from "phaser";
import type { EntityKind, PlayerId } from "@bac/shared";
import { DOG_TROT_POSES } from "../rendering/robot-dog-gait";
import { drawRobotDog } from "./units/robot-dog";
import { texture } from "./drawing";
import { PRESENTATION } from "./presentation";
export const TEAM_COLORS = { 0: "#73c8f5", 1: "#f57d68" } as const;
export function createEntityTextures(scene: Phaser.Scene): void {
  for (const owner of [0, 1] as const) {
    const accent = TEAM_COLORS[owner];
    for (const kind of Object.keys(PRESENTATION) as EntityKind[]) {
      const presentation = PRESENTATION[kind];
      if (kind === "robot-dog") {
        const size = presentation.textureSize;
        const canvas = document.createElement("canvas");
        canvas.width = size * (DOG_TROT_POSES + 1);
        canvas.height = size;
        const context = canvas.getContext("2d")!;
        for (let frame = 0; frame <= DOG_TROT_POSES; frame++) {
          drawRobotDog(context, accent, frame);
          context.translate(size, 0);
        }
        const sheet = scene.textures.addCanvas(
          entityTexture(kind, owner),
          canvas,
        )!;
        for (let frame = 0; frame <= DOG_TROT_POSES; frame++) {
          sheet.add(frame, 0, frame * size, 0, size, size);
        }
        continue;
      }
      texture(
        scene,
        entityTexture(kind, owner),
        presentation.textureSize,
        (context) => presentation.draw(context, accent),
      );
    }
  }
}
export const entityTexture = (kind: EntityKind, owner: PlayerId): string =>
  `${kind}-${owner}`;
