import { expect, test } from "@playwright/test";

test("emits readable Gunboat stern V-wake outside the current PBR hull (normal vs reduced)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Naval Warfare" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Spawn a moving blue Gunboat in open water on Tidal Reach, move it east via
  // legal command, and verify fresh stern wake vertices sit outside opaque hull pixels.
  const probe = await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const wakesMod = "/src/rendering/wakes.ts";
    const metricsMod = "/src/rendering/metrics.ts";
    const unitsMod = "/src/art/units3d/index.ts";
    const { view, issue } = await import(/* @vite-ignore */ session);
    const { gunboatSternPoint } = await import(/* @vite-ignore */ wakesMod);
    const { WORLD_TO_SCREEN } = await import(/* @vite-ignore */ metricsMod);
    const { entitySheet, sheetFrame } = await import(
      /* @vite-ignore */ unitsMod
    );

    const { map } = view.state;
    // Find a wide horizontal strip of open water (TERRAIN_LAKE === 2).
    let startX = 12;
    let startY = 12;
    outer: for (let ty = 4; ty < map.height - 4; ty++) {
      for (let tx = 4; tx < map.width - 10; tx++) {
        let ok = true;
        for (let dx = -1; dx <= 6; dx++) {
          if (map.terrain[ty * map.width + (tx + dx)] !== 2) {
            ok = false;
            break;
          }
        }
        if (ok) {
          startX = tx;
          startY = ty;
          break outer;
        }
      }
    }

    const boat = {
      id: view.state.nextId++,
      kind: "gunboat",
      owner: 0,
      x: startX * 1000 + 500,
      y: startY * 1000 + 500,
      facing: 0,
      health: 220,
      maxHealth: 220,
      shield: 0,
      maxShield: 0,
      cooldown: 0,
      cargo: 0,
      order: { type: "idle" },
    };
    view.state.entities.push(boat);
    view.selected = [boat.id];
    issue({
      type: "move",
      entityIds: [boat.id],
      destination: { x: (startX + 5) * 1000 + 500, y: startY * 1000 + 500 },
    });

    const startPos = { x: boat.x, y: boat.y };
    window.__BAC__!.advance(24);
    const moved = { x: boat.x, y: boat.y };

    // Sample the actual committed gunboat-0.png sprite alpha at the fresh stern
    // wake apex and both V-legs relative to the Gunboat's presented frame.
    const sheet = entitySheet("gunboat")!;
    const frameIndex = sheetFrame("gunboat", boat.facing);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = sheet.urls[0];
    });
    const canvas = document.createElement("canvas");
    canvas.width = sheet.frame;
    canvas.height = sheet.frame;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(
      img,
      frameIndex * sheet.frame,
      0,
      sheet.frame,
      sheet.frame,
      0,
      0,
      sheet.frame,
      sheet.frame,
    );
    const pixels = ctx.getImageData(0, 0, sheet.frame, sheet.frame).data;

    const stern = gunboatSternPoint(moved.x, moved.y, 0);
    const dxPx = (stern.x - moved.x) * WORLD_TO_SCREEN;
    const dyPx = (stern.y - moved.y) * WORLD_TO_SCREEN;
    const ox = sheet.frame * sheet.origin.x;
    const oy = sheet.frame * sheet.origin.y;

    const sampleAlpha = (relX: number, relY: number) => {
      const px = Math.round(ox + relX);
      const py = Math.round(oy + relY);
      if (px < 0 || py < 0 || px >= sheet.frame || py >= sheet.frame) return 0;
      return pixels[(py * sheet.frame + px) * 4 + 3] ?? 0;
    };

    const apexAlpha = sampleAlpha(dxPx, dyPx);
    const leftLegAlpha = sampleAlpha(dxPx - 10, dyPx + 6);
    const rightLegAlpha = sampleAlpha(dxPx - 10, dyPx - 6);

    return {
      movedDistance: Math.hypot(moved.x - startPos.x, moved.y - startPos.y),
      apexAlpha,
      leftLegAlpha,
      rightLegAlpha,
    };
  });

  expect(probe.movedDistance).toBeGreaterThan(800);
  // Every vertex of a fresh V-wake lies outside the opaque PBR Gunboat hull.
  expect(probe.apexAlpha).toBeLessThan(32);
  expect(probe.leftLegAlpha).toBeLessThan(32);
  expect(probe.rightLegAlpha).toBeLessThan(32);

  // Freeze the match with native Pause before comparing normal vs reduced motion.
  await page.getByRole("button", { name: /^Pause/ }).click();
  const normalSnap = await page.evaluate(() =>
    JSON.stringify(window.__BAC__!.snapshot().state),
  );
  await page.screenshot({
    path: test.info().outputPath("gunboat-wake-normal.png"),
  });

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => r())),
  );
  const reducedSnap = await page.evaluate(() =>
    JSON.stringify(window.__BAC__!.snapshot().state),
  );
  await page.screenshot({
    path: test.info().outputPath("gunboat-wake-reduced.png"),
  });
  expect(reducedSnap).toBe(normalSnap);
});
