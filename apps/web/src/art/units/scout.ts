import { polygon, type Context } from "../drawing";
import { drawSoldier } from "./soldier";

export function drawScout(context: Context, accent: string): void {
  drawSoldier(context, accent, false);
  polygon(
    context,
    [
      [14, 23],
      [22, 21],
      [23, 34],
      [17, 37],
      [12, 32],
    ],
    "#918362",
  );
  context.fillStyle = "#e6c97b";
  context.fillRect(31, 14, 8, 3);
  context.fillStyle = "#253c38";
  context.fillRect(15, 15, 2, 10);
}
