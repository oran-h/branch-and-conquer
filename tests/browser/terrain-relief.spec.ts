import { expect, test } from "@playwright/test";
import type { Battlefield } from "../../packages/shared/src/world";

test("relief follows hill and valley tiles at either backing density", async ({
  page,
}) => {
  await page.goto("/");
  const samples = await page.evaluate(async () => {
    const path = "/src/art/battlefield-surface.ts";
    const { topographyRelief } = await import(/* @vite-ignore */ path);
    const width = 24,
      height = 16,
      elevation = Array<number>(width * height).fill(0);
    for (let y = 9; y <= 11; y++)
      for (let x = 14; x <= 16; x++) elevation[y * width + x] = 1;
    for (let y = 9; y <= 11; y++)
      for (let x = 20; x <= 22; x++) elevation[y * width + x] = -1;
    const map: Battlefield = {
      width,
      height,
      elevation,
      terrain: Array(width * height).fill(0),
      deposits: [],
    };
    return [1, 2].map((density) => {
      const canvas = document.createElement("canvas");
      canvas.width = width * 40 * density;
      canvas.height = height * 40 * density;
      const ctx = canvas.getContext("2d")!;
      ctx.scale(density, density);
      ctx.fillStyle = "rgb(80,90,60)";
      ctx.fillRect(0, 0, width * 40, height * 40);
      topographyRelief(ctx, map);
      return [
        [15, 10],
        [21, 10],
        [7, 5],
      ].map(([x, y]) =>
        Array.from(
          ctx.getImageData(
            Math.floor((x! + 0.5) * 40 * density),
            Math.floor((y! + 0.5) * 40 * density),
            1,
            1,
          ).data,
        ).slice(0, 3),
      );
    });
  });
  const flat = [80, 90, 60];
  for (const [hill, valley, plain] of samples) {
    expect(hill).not.toEqual(flat);
    expect(valley).not.toEqual(flat);
    expect(plain).toEqual(flat);
  }
});
