import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";
import { openMoreOrders } from "./menu-helpers";
import { wheelZoomFactor } from "../../apps/web/src/camera/wheel-zoom";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";
import type { view as View } from "../../apps/web/src/game/session";

/** One wheel event's zoom factor (#500): `deltaY` > 0 zooms out. */
const wheelStep = (deltaY: number) =>
  wheelZoomFactor({ deltaX: 0, deltaY, deltaMode: 0 });

/** Screen position of a tile centre, derived from two known entity positions. */
async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!; // blue headquarters
      const b = s.entities.find((e) => e.id === 3)!; // a blue Sentinel
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(3)!;
      const sx = (pb.x - pa.x) / (b.x - a.x),
        sy = (pb.y - pa.y) / (b.y - a.y);
      return {
        x: pa.x + ((tx! + 0.5) * 1000 - a.x) * sx,
        y: pa.y + ((ty! + 0.5) * 1000 - a.y) * sy,
      };
    },
    [tileX, tileY],
  );
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

async function placementHover(page: Page) {
  return page.evaluate(async () => {
    const path = "/src/input/building.ts";
    const building = (await import(
      path
    )) as typeof import("../../apps/web/src/input/building");
    return building.hoveredTile();
  });
}

test("placement preview and native click agree during a held camera pan", async ({
  page,
}) => {
  await page.locator("#production-group-toggle-buildings").click();
  await page.getByRole("button", { name: /Build Turret/ }).click();
  const site = await tilePoint(page, 13, 37);
  await page.mouse.move(site.x, site.y);
  await expect
    .poll(() => placementHover(page))
    .toEqual({ tileX: 13, tileY: 37 });

  const sample = await page.evaluateHandle(async (point) => {
    const rendererPath = "/src/game/create-renderer.ts";
    const buildingPath = "/src/input/building.ts";
    const { battle } = (await import(
      rendererPath
    )) as typeof import("../../apps/web/src/game/create-renderer");
    const { hoveredTile } = (await import(
      buildingPath
    )) as typeof import("../../apps/web/src/input/building");
    const outcome = new Promise<{
      firstMismatch?: { expected: number; actual?: number };
      tileX: number;
    }>((resolve) => {
      const events = battle.sys.game.events;
      const inspectFrame = () => {
        const x = battle.scale.transformX(point.x + window.scrollX);
        const y = battle.scale.transformY(point.y + window.scrollY);
        const world = battle.cameras.main.getWorldPoint(x, y);
        const expected = Math.floor(Math.round(world.x / 0.04) / 1000);
        const actual = hoveredTile()?.tileX;
        if (actual !== expected || expected >= 14) {
          events.off("postrender", inspectFrame);
          resolve({
            firstMismatch:
              actual !== expected ? { expected, actual } : undefined,
            tileX: expected,
          });
        }
      };
      events.on("postrender", inspectFrame);
    });
    return { outcome };
  }, site);
  await page.keyboard.down("d");
  try {
    const result = await sample.evaluate(({ outcome }) => outcome);
    expect(result.firstMismatch).toBeUndefined();
    expect(result.tileX).toBe(14);
    // Record the displayed preview immediately before the native mouseup buys it.
    const clickedPreview = await page.evaluateHandle(async () => {
      const path = "/src/input/building.ts";
      const { hoveredTile } = (await import(
        path
      )) as typeof import("../../apps/web/src/input/building");
      const outcome = new Promise<ReturnType<typeof hoveredTile>>((resolve) => {
        window.addEventListener("mouseup", () => resolve(hoveredTile()), {
          capture: true,
          once: true,
        });
      });
      return { outcome };
    });
    await page.mouse.down();
    await page.mouse.up();
    const expected = await clickedPreview.evaluate(({ outcome }) => outcome);
    await clickedPreview.dispose();
    expect(expected).toBeDefined();
    await expect
      .poll(async () => {
        const turret = (await state(page)).entities.find(
          (e) => e.kind === "turret",
        );
        return (
          turret && {
            tileX: Math.floor(turret.x / 1000),
            tileY: Math.floor(turret.y / 1000),
          }
        );
      })
      .toEqual(expected);
  } finally {
    await sample.dispose();
    await page.keyboard.up("d");
  }
});

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.waitForFunction(
    () => window.__BAC__!.viewDrawn(),
    {},
    { timeout: 10000 },
  );
});

test("zoom refreshes the placement preview and leaving the field clears it", async ({
  page,
}) => {
  await page.locator("#production-group-toggle-buildings").click();
  const build = page.getByRole("button", { name: /Build Turret/ });
  await build.click();
  const center = await tilePoint(page, 15, 37);
  const site = { x: center.x + 5, y: center.y + 5 };
  await page.mouse.move(site.x, site.y);
  const hover = () =>
    page.evaluate(async () => {
      const path = "/src/input/building.ts";
      return (await import(/* @vite-ignore */ path)).hoveredTile() as
        { tileX: number; tileY: number } | undefined;
    });
  await expect.poll(hover).toEqual({ tileX: 15, tileY: 37 });
  const zoom = () =>
    page.evaluate(async () => {
      const path = "/src/game/create-renderer.ts";
      const { battle } = (await import(
        path
      )) as typeof import("../../apps/web/src/game/create-renderer");
      return battle.cameras.main.zoom;
    });
  let expectedZoom = await zoom();
  for (let i = 0; i < 4; i++) {
    expectedZoom *= wheelStep(500);
    await page.mouse.wheel(0, 500);
    await expect.poll(zoom).toBeCloseTo(expectedZoom, 10);
    await page.waitForFunction(
      () => window.__BAC__!.viewDrawn(),
      {},
      { timeout: 10000 },
    );
  }
  const expected = async () => {
    const s = await state(page);
    const a = s.entities.find((e) => e.id === 1)!;
    const b = s.entities.find((e) => e.id === 3)!;
    const positions = await page.evaluate(() => ({
      a: window.__BAC__!.screenPoint(1)!,
      b: window.__BAC__!.screenPoint(3)!,
    }));
    return {
      tileX: Math.floor(
        (a.x +
          (site.x - positions.a.x) /
            ((positions.b.x - positions.a.x) / (b.x - a.x))) /
          1000,
      ),
      tileY: Math.floor(
        (a.y +
          (site.y - positions.a.y) /
            ((positions.b.y - positions.a.y) / (b.y - a.y))) /
          1000,
      ),
    };
  };
  const afterZoom = await expected();
  expect(afterZoom).not.toEqual({ tileX: 15, tileY: 37 });
  await expect.poll(hover).toEqual(afterZoom);
  await page.locator("#minimap").hover();
  await expect.poll(hover).toBeUndefined();
  await page.keyboard.press("Escape");
  await expect(build).toHaveAttribute("aria-pressed", "false");
});

test("minimap camera movement clears placement hover and pause cancels it", async ({
  page,
}) => {
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.locator("#production-group-toggle-buildings").click();
  const build = page.getByRole("button", { name: /Build Turret/ });
  await build.click();
  const site = await tilePoint(page, 13, 37);
  await page.mouse.move(site.x, site.y);
  await expect
    .poll(() => placementHover(page))
    .toEqual({ tileX: 13, tileY: 37 });
  const minimap = page.locator("#minimap");
  const bounds = (await minimap.boundingBox())!;
  const { map, entities } = await state(page);
  const home = entities.find((entity) => entity.id === 1)!;
  await minimap.click({
    position: {
      x: ((home.x / 1000 + 16) / map.width) * bounds.width,
      y: (home.y / 1000 / map.height) * bounds.height,
    },
  });
  await page.waitForFunction(
    () => window.__BAC__!.viewDrawn(),
    {},
    { timeout: 10000 },
  );
  const newHq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  expect(newHq).not.toEqual(hq);
  await expect.poll(() => placementHover(page)).toBeUndefined();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  const newSite = await tilePoint(page, 13, 37);
  await page.mouse.move(newSite.x, newSite.y);
  await expect
    .poll(() => placementHover(page))
    .toEqual({ tileX: 13, tileY: 37 });
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect.poll(() => placementHover(page)).toBeUndefined();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(build).toHaveAttribute("aria-pressed", "false");
  expect((await state(page)).entities.some((e) => e.kind === "turret")).toBe(
    false,
  );
});

test("builds a turret from the headquarters with preview, cancel and cooldown", async ({
  page,
}, testInfo) => {
  // Multiple cancellations, hover previews, two screenshots, build and refund
  // exceed the 30 s default budget on the 72x48 map under software WebGL.
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const build = page.getByRole("button", { name: /Build Turret/ });
  await expect(build).toBeHidden();
  await page.locator("#production-group-toggle-buildings").click();
  await expect(build).toBeEnabled();

  // Escape and right click both leave placement without spending.
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await build.click();
  const site = await tilePoint(page, 13, 37);
  await page.mouse.click(site.x, site.y, { button: "right" });
  await expect(build).toHaveAttribute("aria-pressed", "false");
  expect((await state(page)).entities.some((e) => e.kind === "turret")).toBe(
    false,
  );

  // An illegal site explains itself and keeps placement open.
  await build.click();
  const far = await tilePoint(page, 18, 37);
  await page.mouse.move(far.x, far.y);
  await expect(page.locator("#message")).toHaveText(
    "Build on your territory, connected to your headquarters.",
  );
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Turret.",
  );
  await page.screenshot({
    path: testInfo.outputPath(`turret-preview-${testInfo.project.name}.png`),
  });
  const credits = (await state(page)).players[0].credits;
  await page.mouse.click(site.x, site.y);
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(async () =>
      (await state(page)).entities.filter((e) => e.kind === "turret"),
    )
    .toHaveLength(1);
  const after = await state(page);
  const turret = after.entities.find((e) => e.kind === "turret")!;
  expect(turret.construction).toBeGreaterThan(0);
  expect(after.players[0].credits).toBeLessThanOrEqual(credits - 270 + 40);
  // The cooldown shows on the button and blocks a second placement.
  await expect(build).toBeDisabled();
  await expect(page.locator("#build-turret-cost")).toHaveText(/^\d+ s$/);

  // Selecting the site offers a refund while it is under construction.
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    turret.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#selection-title")).toHaveText("Turret");
  await expect(page.locator("#selection-description")).toContainText(
    "Under construction",
  );
  await page.screenshot({
    path: testInfo.outputPath(
      `turret-construction-${testInfo.project.name}.png`,
    ),
  });
  const cancel = page.getByRole("button", { name: /Cancel construction/ });
  await expect(cancel).toBeVisible();
  await cancel.click();
  await expect
    .poll(async () =>
      (await state(page)).entities.some((e) => e.kind === "turret"),
    )
    .toBe(false);
  expect(errors).toEqual([]);
});

test("the rally flag's tile is refused with a reason, and a click there builds nothing", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const build = page.getByRole("button", { name: /Build Turret/ });
  await page.locator("#production-group-toggle-buildings").click();
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");

  // Blue's flag starts on tile (12, 36); recruits are sent there.
  const rally = (await state(page)).entities.find((e) => e.id === 1)!.rally;
  expect([Math.floor(rally.x / 1000), Math.floor(rally.y / 1000)]).toEqual([
    12, 36,
  ]);
  const flag = await tilePoint(page, 12, 36);
  await page.mouse.move(flag.x, flag.y);
  await expect(page.locator("#message")).toHaveText(
    "Move the rally point before building here.",
  );
  const before = await state(page);
  await page.mouse.click(flag.x, flag.y);
  // The refused click keeps placement open and spends nothing.
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#message")).toHaveText(
    "Move the rally point before building here.",
  );
  const after = await state(page);
  expect(after.entities.some((e) => e.kind === "turret")).toBe(false);
  expect(after.players[0].credits).toBeGreaterThanOrEqual(
    before.players[0].credits,
  );
  expect(after.players[0].nextBuildTick).toBe(0);

  // A legal tile nearby still reads as buildable.
  const site = await tilePoint(page, 13, 37);
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Turret.",
  );
  await page.keyboard.press("Escape");
  await expect(build).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

test("a tile with a mine is refused with a reason, and a click there builds nothing", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const build = page.getByRole("button", { name: /Build Turret/ });
  const site = await tilePoint(page, 13, 37);

  // Control: the same tile is a legal Turret site until a mine is on it.
  await page.locator("#production-group-toggle-buildings").click();
  await build.click();
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Turret.",
  );
  await page.keyboard.press("Escape");
  await expect(build).toHaveAttribute("aria-pressed", "false");

  // Send a Sentinel to that tile, then let it plant a mine there.
  const sentinel = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinel.x, sentinel.y);
  await page.mouse.click(site.x, site.y, { button: "right" });
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(400));
  const arrived = (await state(page)).entities.find((e) => e.id === 3)!;
  expect([Math.floor(arrived.x / 1000), Math.floor(arrived.y / 1000)]).toEqual([
    13, 37,
  ]);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await openMoreOrders(page);
  await page.getByRole("button", { name: /Place mine/ }).click();
  await expect
    .poll(async () => (await state(page)).mines)
    .toEqual([{ owner: 0, tileX: 13, tileY: 37 }]);

  // The preview now refuses the tile with the mine's reason.
  await page.locator("#production-group-toggle-buildings").click();
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText("Mine occupies this tile.");
  const before = await state(page);
  await page.mouse.click(site.x, site.y);
  // The refused click keeps placement open and spends nothing.
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#message")).toHaveText("Mine occupies this tile.");
  const after = await state(page);
  expect(after.entities.some((e) => e.kind === "turret")).toBe(false);
  expect(after.players[0].credits).toBeGreaterThanOrEqual(
    before.players[0].credits,
  );
  expect(after.players[0].nextBuildTick).toBe(0);
  expect(after.mines).toEqual([{ owner: 0, tileX: 13, tileY: 37 }]);
  await page.keyboard.press("Escape");
  await expect(build).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

/** Builds a turret at (13,37) through the UI and finishes its construction. */
async function finishedTurret(page: Page) {
  await page.locator("#production-group-toggle-buildings").click();
  await page.getByRole("button", { name: /Build Turret/ }).click();
  const site = await tilePoint(page, 13, 37);
  await page.mouse.move(site.x, site.y);
  await page.mouse.click(site.x, site.y);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(260));
  const turret = (await state(page)).entities.find((e) => e.kind === "turret")!;
  expect(turret.construction).toBe(0);
  return turret;
}

test("a finished turret guards the base", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const turret = await finishedTurret(page);
  // Battlefield clicks are ignored while paused.
  await page.getByRole("button", { name: /^Resume/ }).click();
  // The pause banner hides on the next panel update; wait so it cannot catch the click.
  await expect(page.locator("#paused-banner")).toBeHidden();
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    turret.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#selection-description")).toHaveText(
    "Guarding · fires at enemies in range",
  );
  // An undamaged turret offers Repair in More orders and explains why it is unavailable.
  await openMoreOrders(page);
  const repair = page.getByRole("button", { name: /^Repair/ });
  await expect(repair).toBeVisible();
  await expect(repair).toBeDisabled();
  await expect(repair).toHaveAttribute("title", "Already at full health.");
  await expect(page.locator("#repair-cost")).toHaveText("Full");
  // Buildings cannot take movement orders.
  await expect(
    page.getByRole("button", { name: /Attack move/ }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Stop/ })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Cancel construction/ }),
  ).toBeHidden();
  await page.screenshot({
    path: testInfo.outputPath(`turret-built-${testInfo.project.name}.png`),
  });
});

test("a selected building's repair countdown pauses and resumes with the match", async ({
  page,
}) => {
  const turret = await finishedTurret(page);
  await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const building = view.state.entities.find((entity) => entity.id === id)!;
    building.health = Math.floor(building.maxHealth / 2);
    view.state.players[0].credits = 10000;
  }, turret.id);

  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    turret.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#selection-description")).toHaveText(
    "Guarding · fires at enemies in range",
  );
  await page.locator("#repair").click();
  await expect(page.locator("#selection-description")).toContainText(
    "Repairing · 10s remaining",
  );

  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.getByRole("button", { name: /^Resume/ })).toBeVisible();
  const paused = (await state(page)).entities.find(
    (entity) => entity.id === turret.id,
  )!;
  const pausedRemaining = paused.repair!.remaining;
  const pausedDescription = await page
    .locator("#selection-description")
    .textContent();
  await page.waitForTimeout(100);
  expect(
    (await state(page)).entities.find((entity) => entity.id === turret.id)!
      .repair!.remaining,
  ).toBe(pausedRemaining);
  await expect(page.locator("#selection-description")).toHaveText(
    pausedDescription!,
  );

  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    TICKS_PER_SECOND,
  );
  const resumed = (await state(page)).entities.find(
    (entity) => entity.id === turret.id,
  )!;
  expect(resumed.repair!.remaining).toBeLessThan(pausedRemaining);
  await expect(page.locator("#selection-description")).toContainText(
    `Repairing · ${Math.ceil(resumed.repair!.remaining / TICKS_PER_SECOND)}s remaining`,
  );
});

test("restart clears a finished turret and the build cooldown", async ({
  page,
}) => {
  // Restart rebuilds the whole battlefield. In the maintainer's isolated
  // 2-CPU container at 1920×1080 the trace measured ~12.4 s of game load
  // before the test body and ~9.7 s for the Restart click and reset alone,
  // so this scenario does nothing else and gets a bounded 120 s budget.
  test.setTimeout(120000);
  await finishedTurret(page);
  expect((await state(page)).players[0].nextBuildTick).toBeGreaterThan(0);
  await restartFromPause(page);
  expect((await state(page)).entities.some((e) => e.kind === "turret")).toBe(
    false,
  );
  expect((await state(page)).players[0].nextBuildTick).toBe(0);
});

test("Build and Airstrike targeting cancel each other; the last choice decides the click", async ({
  page,
}) => {
  const build = page.locator("#build-turret");
  const airstrike = page.locator("#airstrike");
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const site = await tilePoint(page, 13, 37);
  const spent = async () => {
    const s = await state(page);
    return 360 + s.players[0].gathered - s.players[0].credits;
  };

  // Build → Airstrike: only Airstrike stays armed, and the click buys a flight.
  await page.locator("#production-group-toggle-buildings").click();
  await build.click();
  await page.locator("#production-group-toggle-abilities").click();
  await airstrike.click();
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await expect(airstrike).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(site.x, site.y);
  await expect.poll(spent).toBe(150);
  const s = await state(page);
  expect(s.entities.some((e) => e.kind === "turret")).toBe(false);
  expect(
    s.airstrikes.length +
      s.commands.filter((c) => c.type === "airstrike").length,
  ).toBe(1);
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  await expect(build).toHaveAttribute("aria-pressed", "false");
});

test("Airstrike → Build switches to placement, and cancelling leaves no hidden mode", async ({
  page,
}) => {
  const build = page.locator("#build-turret");
  const airstrike = page.locator("#airstrike");
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const site = await tilePoint(page, 13, 37);
  const empty = await tilePoint(page, 12, 38);
  const spent = async () => {
    const s = await state(page);
    return 360 + s.players[0].gathered - s.players[0].credits;
  };

  // Escape after each mode: the next click buys nothing.
  const modes = [
    { tab: "#production-group-toggle-buildings", button: build },
    { tab: "#production-group-toggle-abilities", button: airstrike },
  ];
  for (const mode of modes) {
    await page.locator(mode.tab).click();
    await mode.button.click();
    await page.keyboard.press("Escape");
    await expect(mode.button).toHaveAttribute("aria-pressed", "false");
    await page.mouse.click(site.x, site.y);
  }
  // Right click after each mode: the next click buys nothing.
  for (const mode of modes) {
    await page.locator(mode.tab).click();
    await mode.button.click();
    await page.mouse.click(empty.x, empty.y, { button: "right" });
    await expect(mode.button).toHaveAttribute("aria-pressed", "false");
    await page.mouse.click(site.x, site.y);
  }
  await page.waitForTimeout(300);
  expect(await spent()).toBe(0);

  // Airstrike → Build: only placement stays armed, and the click builds.
  await page.locator("#production-group-toggle-abilities").click();
  await airstrike.click();
  await page.locator("#production-group-toggle-buildings").click();
  await build.click();
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(site.x, site.y);
  await expect.poll(spent).toBe(270);
  const s = await state(page);
  expect(s.entities.filter((e) => e.kind === "turret")).toHaveLength(1);
  expect(s.airstrikes).toEqual([]);
});

test("Attack move after Build issues the attack move instead of buying a turret", async ({
  page,
}) => {
  const build = page.getByRole("button", { name: /Build Turret/ });
  const attackMove = page.getByRole("button", { name: /Attack move/ });
  const site = await tilePoint(page, 13, 37);
  await page.locator("#production-group-toggle-buildings").click();
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await attackMove.click();
  await expect(attackMove).toHaveClass(/active/);
  await expect(page.locator("#message")).toHaveText(
    "Attack move: click a destination on the battlefield.",
  );
  const before = await state(page);
  const army = before.entities
    .filter((e) => e.owner === 0 && e.kind === "soldier")
    .map((e) => e.id);
  expect(army).toHaveLength(3);
  await page.mouse.click(site.x, site.y);
  await expect
    .poll(async () =>
      (await state(page)).entities
        .filter((e) => army.includes(e.id))
        .map((e) => e.order.type),
    )
    .toEqual(["attack-move", "attack-move", "attack-move"]);
  const after = await state(page);
  expect(after.entities.some((e) => e.kind === "turret")).toBe(false);
  expect(after.players[0].credits - after.players[0].gathered).toBe(
    before.players[0].credits - before.players[0].gathered,
  );
  await expect(attackMove).not.toHaveClass(/active/);
});

test("Build after Attack move switches to placement, and the click builds", async ({
  page,
}) => {
  const build = page.locator("#build-turret");
  const attackMove = page.locator("#attack-move");
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  const site = await tilePoint(page, 13, 37);
  // While attack move is armed a battlefield click is its destination, so
  // select the headquarters first and arm attack move with its E shortcut.
  await page.mouse.click(hq.x, hq.y);
  await page.locator("#production-group-toggle-buildings").click();
  await expect(build).toBeEnabled();
  await page.keyboard.press("e");
  await expect(page.locator("#message")).toHaveText(
    "Attack move: click a destination on the battlefield.",
  );
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await expect(attackMove).not.toHaveClass(/active/);
  await page.mouse.click(site.x, site.y);
  await expect
    .poll(async () =>
      (await state(page)).entities.filter((e) => e.kind === "turret"),
    )
    .toHaveLength(1);
  const s = await state(page);
  expect(
    s.entities.filter(
      (e) => e.owner === 0 && e.kind === "soldier" && e.order.type !== "idle",
    ),
  ).toEqual([]);
});
