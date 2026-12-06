import { expect, test } from "@playwright/test";

test("new units and buildings paint both team portraits through the shared fallback", async ({
  page,
}) => {
  await page.goto("/");
  const portraits = await page.evaluate(async () => {
    const path = "/src/art/portraits.ts";
    const { drawPortrait } = await import(/* @vite-ignore */ path);
    const scene = {
      textures: { exists: () => false },
    } as unknown as Parameters<typeof drawPortrait>[0];
    return (["flame-trooper", "cryo-trooper", "repair-depot"] as const).flatMap(
      (kind) =>
        ([0, 1] as const).map((owner) => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 128;
          const painted = drawPortrait(scene, kind, owner, canvas);
          const pixels = canvas
            .getContext("2d")!
            .getImageData(0, 0, canvas.width, canvas.height).data;
          let opaque = 0;
          for (let i = 3; i < pixels.length; i += 4) {
            if (pixels[i]! > 0) opaque++;
          }
          return { kind, owner, painted, opaque };
        }),
    );
  });
  for (const portrait of portraits) {
    expect(portrait.painted).toBe(true);
    expect(portrait.opaque).toBeGreaterThan(0);
  }
});

test("Thief draws its dedicated last PBR atlas frame for both teams", async ({
  page,
}) => {
  await page.goto("/");
  const results = await page.evaluate(async () => {
    const portraitsPath = "/src/art/portraits.ts";
    const unitsPath = "/src/art/units3d/index.ts";
    const { drawPortrait } = (await import(
      /* @vite-ignore */ portraitsPath
    )) as typeof import("../../apps/web/src/art/portraits");
    const { PORTRAIT_KINDS, PORTRAIT_SHEET } = (await import(
      /* @vite-ignore */ unitsPath
    )) as typeof import("../../apps/web/src/art/units3d/index");
    const outcomes = [];
    for (const owner of [0, 1] as const) {
      const image = new Image();
      image.src = PORTRAIT_SHEET.urls[owner];
      await image.decode();
      const scene = {
        textures: {
          exists: (key: string) => key === PORTRAIT_SHEET.texture(owner),
          get: () => ({ getSourceImage: () => image }),
        },
      } as unknown as Parameters<typeof drawPortrait>[0];
      const canvas = document.createElement("canvas");
      canvas.id = `thief-portrait-${owner}`;
      document.body.append(canvas);
      const painted = drawPortrait(scene, "thief", owner, canvas);
      const data = canvas
        .getContext("2d")!
        .getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) opaque++;
      outcomes.push({ owner, painted, opaque, sheetWidth: image.width });
    }
    return {
      outcomes,
      count: PORTRAIT_KINDS.length,
      last: PORTRAIT_KINDS.at(-1),
    };
  });
  expect(results.last).toBe("thief");
  for (const result of results.outcomes) {
    expect(result.sheetWidth).toBe(results.count * 128);
    expect(result.painted).toBe(true);
    expect(result.opaque).toBeGreaterThan(0);
  }
  await page
    .locator("#thief-portrait-0")
    .screenshot({ path: test.info().outputPath("thief-blue.png") });
  await page
    .locator("#thief-portrait-1")
    .screenshot({ path: test.info().outputPath("thief-red.png") });
});
