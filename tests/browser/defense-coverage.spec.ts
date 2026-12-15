import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";

type ScreenPoint = { x: number; y: number };

const TURRET_RANGE = 4000;
const IRON_DOME_RANGE = 6000;
const WORLD_TO_SCREEN = 0.04;
/**
 * Positions relative to the player's headquarters, so the staged defense
 * and the hovered site stay in the opening view whichever corner the map
 * puts the base in. Fixed world positions broke when the battlefield grew
 * and the base moved (#490).
 */
const STAGE_OFFSET = { x: 6000, y: 0 };
const HOVER_OFFSET = { x: 4000, y: 3000 };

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

/** Spawns one finished defense with the simulation's own factory. */
async function stageDefense(
  page: Page,
  kind: "turret" | "iron-dome" = "turret",
): Promise<number> {
  const module = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
  return page.evaluate(
    async ({ path, offset, defense }) => {
      const { spawnEntity } = (await import(
        /* @vite-ignore */ path
      )) as typeof import("../../packages/simulation/src");
      const session = "/src/game/session.ts";
      const { view } = (await import(
        /* @vite-ignore */ session
      )) as typeof import("../../apps/web/src/game/session");
      const hq = view.state.entities.find(
        (e) => e.owner === 0 && e.kind === "headquarters",
      )!;
      const at = { x: hq.x + offset.x, y: hq.y + offset.y };
      return spawnEntity(view.state, defense, 0, at).id;
    },
    { path: module, offset: STAGE_OFFSET, defense: kind },
  );
}

const stageTurret = (page: Page) => stageDefense(page, "turret");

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
function ringGeometry(
  centre: ScreenPoint,
  zoomLevel: number,
  range = TURRET_RANGE,
) {
  const radius = range * WORLD_TO_SCREEN * zoomLevel;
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
 * Counts pixels that became pale blue (or violet) inside a thin annulus around
 * the staged defense, relative to a baseline screenshot. The terrain there
 * already contains blue crystals, so an absolute colour count would be
 * misleading; only the overlay's own contribution is measured. The proposed
 * footprint and range are green/red and never satisfy the blue test.
 */
async function addedCoveragePixels(
  page: Page,
  baseline: Buffer,
  centre: ScreenPoint,
  zoomLevel: number,
  { range = TURRET_RANGE, colour = "blue" as "blue" | "violet" } = {},
): Promise<number> {
  const { radius, margin, clip } = ringGeometry(centre, zoomLevel, range);
  const current = await page.screenshot({ clip });
  return page.evaluate(
    async ({ beforeData, afterData, ringRadius, ringMargin, wanted }) => {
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
        // The air-only violet (#490) has red close to blue, so it fails this.
        if (wanted === "violet")
          return r > 160 && b > 170 && g < r - 35 && g < b - 35;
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
          if (!blue(after.pixels, i)) continue;
          // Count only what the overlay itself paints: skip pixels within
          // 2 px of a matching pixel already in the baseline, where a ring
          // crosses an existing line of that colour (such as the light-blue
          // territory outline drawn during placement) and blends with it.
          let existing = false;
          for (let dy = -2; dy <= 2 && !existing; dy++)
            for (let dx = -2; dx <= 2 && !existing; dx++) {
              const nx = x + dx,
                ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= after.width || ny >= after.height)
                continue;
              existing = blue(before.pixels, (ny * after.width + nx) * 4);
            }
          if (!existing) count++;
        }
      }
      return count;
    },
    {
      beforeData: [...baseline],
      afterData: [...current],
      ringRadius: radius,
      ringMargin: margin,
      wanted: colour,
    },
  );
}

test("existing defense coverage appears, updates and leaves with placement", async ({
  page,
}, info) => {
  test.setTimeout(360000);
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
      centre.x +
      (HOVER_OFFSET.x - STAGE_OFFSET.x) * WORLD_TO_SCREEN * zoomLevel,
    y:
      centre.y +
      (HOVER_OFFSET.y - STAGE_OFFSET.y) * WORLD_TO_SCREEN * zoomLevel,
  };
  const baseline = await page.screenshot({
    clip: ringGeometry(centre, zoomLevel).clip,
  });
  const added = () => addedCoveragePixels(page, baseline, centre, zoomLevel);

  const build = page.getByRole("button", { name: /Build Sniper Tower/ });
  const hq = await screenPoint(page, 1);
  await page.mouse.click(hq.x, hq.y);
  // Build buttons live in the headquarters' Buildings tab.
  await page.locator("#production-group-toggle-buildings").click();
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

test("an air-only Iron Dome's coverage is drawn in its own style, not as ground coverage (#490)", async ({
  page,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.evaluate(async () => {
    const path = "/src/game/MatchLoop.ts";
    const { MatchLoop } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/MatchLoop");
    MatchLoop.prototype.advance = () => true;
  });

  // Staged unfinished: an unfinished defense draws no ring, so the baseline
  // below can be taken during placement. It then already holds everything
  // else placement draws (such as the territory outline, which is light
  // blue), and only the dome's own ring is measured.
  const domeId = await stageDefense(page, "iron-dome");
  await patchTurret(page, domeId, { construction: 1 });
  await settle(page);
  const [centre, zoomLevel] = await Promise.all([
    screenPoint(page, domeId),
    zoom(page),
  ]);
  const ring = { range: IRON_DOME_RANGE };

  // Place a Turret (a ground defense) while the dome is the only defense.
  const hq = await screenPoint(page, 1);
  await page.mouse.click(hq.x, hq.y);
  await page.locator("#production-group-toggle-buildings").click();
  const build = page.getByRole("button", { name: /Build Turret/ });
  await build.click();
  const site = {
    x:
      centre.x +
      (HOVER_OFFSET.x - STAGE_OFFSET.x) * WORLD_TO_SCREEN * zoomLevel,
    y:
      centre.y +
      (HOVER_OFFSET.y - STAGE_OFFSET.y) * WORLD_TO_SCREEN * zoomLevel,
  };
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Turret.",
  );
  await settle(page);
  const baseline = await page.screenshot({
    clip: ringGeometry(centre, zoomLevel, IRON_DOME_RANGE).clip,
  });
  await patchTurret(page, domeId, { construction: 0 });
  await settle(page);
  expect(
    await addedCoveragePixels(page, baseline, centre, zoomLevel, {
      ...ring,
      colour: "violet",
    }),
    "the dome's reach is drawn in the air-only style",
  ).toBeGreaterThan(25);
  expect(
    await addedCoveragePixels(page, baseline, centre, zoomLevel, ring),
    "no ground-style (blue) ring around an air-only defense",
  ).toBeLessThanOrEqual(10);

  await page.keyboard.press("Escape");
  await settle(page);
  expect(
    await addedCoveragePixels(page, baseline, centre, zoomLevel, {
      ...ring,
      colour: "violet",
    }),
    "leaving placement removes the air-only ring",
  ).toBeLessThanOrEqual(10);
  expect(errors).toEqual([]);
});
