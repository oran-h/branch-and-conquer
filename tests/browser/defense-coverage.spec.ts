import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";

type ScreenPoint = { x: number; y: number };

const TURRET_RANGE = 4000;
const WORLD_TO_SCREEN = 0.04;
const STAGED_TURRET = { x: 8500, y: 10500 };
const HOVER_SITE = { x: 10500, y: 13500 };

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

async function screenPoint(page: Page, id: number): Promise<ScreenPoint> {
  return (await page.evaluate(
    (entityId) => window.__BAC__!.screenPoint(entityId),
    id,
  ))!;
}

/** Current camera zoom, measured from two fixed, friendly entities. */
async function zoom(page: Page): Promise<number> {
  return page.evaluate(() => {
    const game = window.__BAC__!;
    const s = game.snapshot().state;
    const hq = s.entities.find((e) => e.id === 1)!;
    const other = s.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    return (
      (game.screenPoint(hq.id)!.x - game.screenPoint(other.id)!.x) /
      ((hq.x - other.x) * 0.04)
    );
  });
}

/** Waits for two completed frames after a direct state mutation. */
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

/** Spawns one finished turret with the simulation's own factory. */
async function stageTurret(page: Page): Promise<number> {
  const module = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
  return page.evaluate(
    async ({ path, at }) => {
      const { spawnEntity } = (await import(
        /* @vite-ignore */ path
      )) as typeof import("../../packages/simulation/src");
      const session = "/src/game/session.ts";
      const { view } = (await import(
        /* @vite-ignore */ session
      )) as typeof import("../../apps/web/src/game/session");
      return spawnEntity(view.state, "turret", 0, at).id;
    },
    { path: module, at: STAGED_TURRET },
  );
}

async function patchTurret(
  page: Page,
  id: number,
  patch: { construction?: number; health?: number },
): Promise<void> {
  await page.evaluate(
    async ({ entityId, values }) => {
      const session = "/src/game/session.ts";
      const { view } = (await import(
        /* @vite-ignore */ session
      )) as typeof import("../../apps/web/src/game/session");
      const turret = view.state.entities.find((e) => e.id === entityId);
      if (!turret) throw new Error("the staged turret disappeared");
      Object.assign(turret, values);
    },
    { entityId: id, values: patch },
  );
}

/** Square screenshot around the staged turret, in CSS pixels. */
function ringGeometry(centre: ScreenPoint, zoomLevel: number) {
  const radius = TURRET_RANGE * WORLD_TO_SCREEN * zoomLevel;
  const margin = 6;
  const half = Math.ceil(radius + margin + 2);
  return {
    radius,
    margin,
    clip: {
      x: Math.round(centre.x - half),
      y: Math.round(centre.y - half),
      width: half * 2,
      height: half * 2,
    },
  };
}

/**
 * Counts pixels that became pale blue inside a thin annulus around the staged
 * turret, relative to a baseline captured before placement. The terrain there
 * already contains blue crystals, so an absolute colour count would be
 * misleading; only the overlay's own contribution is measured. The proposed
 * footprint and range are green/red and never satisfy the blue test.
 */
async function addedCoveragePixels(
  page: Page,
  baseline: Buffer,
  centre: ScreenPoint,
  zoomLevel: number,
): Promise<number> {
  const { radius, margin, clip } = ringGeometry(centre, zoomLevel);
  const current = await page.screenshot({ clip });
  return page.evaluate(
    async ({ beforeData, afterData, ringRadius, ringMargin }) => {
      const decode = async (data: number[]) => {
        const image = await createImageBitmap(
          new Blob([new Uint8Array(data)], { type: "image/png" }),
        );
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        return {
          width: image.width,
          height: image.height,
          pixels: context.getImageData(0, 0, image.width, image.height).data,
        };
      };
      const before = await decode(beforeData);
      const after = await decode(afterData);
      const blue = (pixels: Uint8ClampedArray, i: number) => {
        const r = pixels[i]!;
        const g = pixels[i + 1]!;
        const b = pixels[i + 2]!;
        return b > 130 && b > r + 30 && b > g + 12;
      };
      const cx = after.width / 2;
      const cy = after.height / 2;
      let count = 0;
      for (let y = 0; y < after.height; y++) {
        for (let x = 0; x < after.width; x++) {
          const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          if (
            distance < ringRadius - ringMargin ||
            distance > ringRadius + ringMargin
          )
            continue;
          const i = (y * after.width + x) * 4;
          if (blue(after.pixels, i) && !blue(before.pixels, i)) count++;
        }
      }
      return count;
    },
    {
      beforeData: [...baseline],
      afterData: [...current],
      ringRadius: radius,
      ringMargin: margin,
    },
  );
}

test("existing defense coverage appears, updates and leaves with placement", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  // Freeze simulation ticks while leaving placement armed. Baseline and
  // later screenshots then differ only by the overlay under test.
  await page.evaluate(async () => {
    const path = "/src/game/MatchLoop.ts";
    const { MatchLoop } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/MatchLoop");
    MatchLoop.prototype.advance = () => true;
  });

  const turretId = await stageTurret(page);
  await settle(page);
  const [centre, zoomLevel] = await Promise.all([
    screenPoint(page, turretId),
    zoom(page),
  ]);
  const site = {
    x:
      centre.x + (HOVER_SITE.x - STAGED_TURRET.x) * WORLD_TO_SCREEN * zoomLevel,
    y:
      centre.y + (HOVER_SITE.y - STAGED_TURRET.y) * WORLD_TO_SCREEN * zoomLevel,
  };
  const baseline = await page.screenshot({
    clip: ringGeometry(centre, zoomLevel).clip,
  });
  const added = () => addedCoveragePixels(page, baseline, centre, zoomLevel);

  const build = page.getByRole("button", { name: /Build Sniper Tower/ });
  const hq = await screenPoint(page, 1);
  await page.mouse.click(hq.x, hq.y);
  await build.click();
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Sniper Tower.",
  );
  await settle(page);
  expect(await added(), "a completed turret's range is drawn").toBeGreaterThan(
    25,
  );
  await page.locator(".battlefield").screenshot({
    path: info.outputPath(`coverage-${info.project.name}.png`),
  });

  // An unfinished tower must not promise coverage it cannot provide yet.
  await patchTurret(page, turretId, { construction: 1 });
  await settle(page);
  expect(
    await added(),
    "a constructing turret has no range ring",
  ).toBeLessThanOrEqual(10);
  await patchTurret(page, turretId, { construction: 0 });
  await settle(page);
  expect(await added(), "completion adds the range ring again").toBeGreaterThan(
    25,
  );

  // Right click leaves placement and removes every preview ring.
  await page.mouse.click(site.x, site.y, { button: "right" });
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await settle(page);
  expect(
    await added(),
    "right-click cancels the coverage display",
  ).toBeLessThanOrEqual(10);

  // Escape does the same, and losing the tower removes its ring immediately.
  await build.click();
  await page.mouse.move(site.x, site.y);
  await settle(page);
  expect(
    await added(),
    "re-entering placement restores coverage",
  ).toBeGreaterThan(25);
  await patchTurret(page, turretId, { health: 0 });
  await settle(page);
  expect(
    await added(),
    "a destroyed turret no longer provides coverage",
  ).toBeLessThanOrEqual(10);
  await page.keyboard.press("Escape");
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#message")).toHaveText("Construction cancelled.");
  expect(
    (await state(page)).entities.some((e) => e.kind === "sniper-tower"),
  ).toBe(false);
  expect(errors).toEqual([]);
});
