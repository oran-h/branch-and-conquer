import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { muzzle } from "../../apps/web/src/rendering/buildings";
import { PRESENTATION } from "../../apps/web/src/art/presentation";
import { exploreBattlefield } from "./fog";

type ScreenPoint = { x: number; y: number };

/**
 * Screen position of a world point. The blue headquarters (id 1) and a second
 * entity give the camera's offset and its uniform zoom.
 */
async function worldPoint(
  page: Page,
  x: number,
  y: number,
  otherId: number,
): Promise<ScreenPoint> {
  return page.evaluate(
    ([wx, wy, id]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === id)!;
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(id!)!;
      const scale = (pb.x - pa.x) / (b.x - a.x);
      return { x: pa.x + (wx! - a.x) * scale, y: pa.y + (wy! - a.y) * scale };
    },
    [x, y, otherId],
  );
}

/** Screen position of a tile centre; entity 3 is a blue starting Sentinel. */
const tilePoint = (page: Page, tileX: number, tileY: number) =>
  worldPoint(page, (tileX + 0.5) * 1000, (tileY + 0.5) * 1000, 3);

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

/** The player's own Sniper Tower. */
const tower = async (page: Page) =>
  (await state(page)).entities.find(
    (e) => e.kind === "sniper-tower" && e.owner === 0,
  );

/** Wait for the camera transform used by the next native pointer action. */
async function drawnView(page: Page) {
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.viewDrawn()))
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
  // The pause banner covers the headquarters at 1366×768 until it hides, so a
  // click made straight away would hit the banner (#459), as in buildings.spec.
  await expect(page.locator("#paused-banner")).toBeHidden();
  await drawnView(page);
});

/**
 * Tile 5 tiles east of the headquarters (at tile 8, 37), a legal Sniper Tower
 * site on the 72×48 map; the old (10, 13) is now 24 tiles away (#459).
 */
const TOWER_SITE = { tileX: 13, tileY: 37 };

/**
 * Builds a Sniper Tower at TOWER_SITE with native clicks on the headquarters,
 * its build button and the site. `whilePreviewing` runs while the placement
 * preview is shown.
 */
async function buildTower(
  page: Page,
  whilePreviewing?: (site: ScreenPoint) => Promise<unknown>,
) {
  const build = page.getByRole("button", { name: /Build Sniper Tower/ });
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(build).toBeEnabled();
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  const site = await tilePoint(page, TOWER_SITE.tileX, TOWER_SITE.tileY);
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Sniper Tower.",
  );
  await whilePreviewing?.(site);
  await page.mouse.click(site.x, site.y);
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(async () => (await tower(page))?.construction)
    .toBeGreaterThan(0);
}

test("builds a Sniper Tower from the headquarters and it engages the opponent's attack", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(
    page.getByRole("button", { name: /Build Sniper Tower/ }),
  ).toBeHidden();
  const credits = (await state(page)).players[0].credits;
  await buildTower(page, async () => {
    await expect(page.locator("#build-sniper-tower-cost")).toHaveText("◆ 300");
    // Both defenses are offered side by side.
    await expect(
      page.getByRole("button", { name: /Build Turret/ }),
    ).toBeVisible();
  });
  expect((await state(page)).players[0].credits).toBeLessThanOrEqual(
    credits - 300 + 40,
  );

  // Finished, it reports its role like any defense.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(310));
  const built = (await tower(page))!;
  expect(built.construction).toBe(0);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    built.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#selection-title")).toHaveText("Sniper Tower");
  await expect(page.locator("#selection-description")).toHaveText(
    "Guarding · fires at enemies in range",
  );

  // Let the computer opponent's own attack arrive: the tower fires, then
  // reloads for its full cooldown.
  await page.getByRole("button", { name: /^Pause/ }).click();
  const reloading = await page.evaluate(() => {
    const game = window.__BAC__!;
    for (let i = 0; i < 6000; i++) {
      game.advance(1);
      const s = game.snapshot().state;
      const t = s.entities.find((e) => e.kind === "sniper-tower");
      if (!t) return null;
      if (t.nextAttack > s.tick) return t.nextAttack - s.tick;
    }
    return null;
  });
  expect(reloading).toBe(79);
  expect(errors).toEqual([]);
});

/** Centres the view on a world point with a native minimap click. */
async function focus(page: Page, at: { x: number; y: number }) {
  const map = (await state(page)).map;
  const minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (at.x / (map.width * 1000)) * box.width,
      y: (at.y / (map.height * 1000)) * box.height,
    },
  });
  await drawnView(page);
}

/** Screen pixels per battlefield pixel: the camera zoom. */
const zoom = (page: Page, id: number) =>
  page.evaluate((otherId) => {
    const game = window.__BAC__!;
    const s = game.snapshot().state;
    const a = s.entities.find((e) => e.id === 1)!,
      b = s.entities.find((e) => e.id === otherId)!;
    return (
      (game.screenPoint(otherId)!.x - game.screenPoint(1)!.x) /
      ((b.x - a.x) * 0.04)
    );
  }, id);

/**
 * Screen point 90% of the way along a tower's drawn rifle, from its pivot
 * to its muzzle, using the renderer's own barrel geometry.
 */
async function riflePoint(page: Page, id: number) {
  const t = (await state(page)).entities.find((e) => e.id === id)!;
  const at = await page.evaluate(
    (towerId) => window.__BAC__!.screenPoint(towerId)!,
    id,
  );
  const pivotY = -PRESENTATION["sniper-tower"].barrel!.pivotY,
    end = muzzle("sniper-tower", 0, 0, t.facing)!;
  const offset = { x: end.x * 0.9, y: pivotY + (end.y - pivotY) * 0.9 };
  // Outside the tower's hit circle: only the rifle is under the point.
  expect(Math.hypot(offset.x, offset.y) / 0.04).toBeGreaterThan(
    PRESENTATION["sniper-tower"].hitRadius,
  );
  const scale = await zoom(page, id);
  return { x: at.x + offset.x * scale, y: at.y + offset.y * scale };
}

test("a click on the rifle selects your tower and attacks an enemy one", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Staged target: the opponent spends its credits on units and never builds
  // a Sniper Tower itself yet (#58), so the test spawns a finished one at its
  // base with the simulation's own spawnEntity. Every click below is native.
  const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
  await page.evaluate(async (path) => {
    const { spawnEntity } = await import(/* @vite-ignore */ path);
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    spawnEntity(view.state, "sniper-tower", 1, { x: 30_500, y: 15_500 });
  }, simulation);
  // The enemy tower stands on ground blue has not explored; this case tests
  // rifle targeting, so it starts with the battlefield explored (see fog.ts).
  await exploreBattlefield(page);
  await buildTower(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(310));
  const towers = (await state(page)).entities.filter(
    (e) => e.kind === "sniper-tower",
  );
  const mine = towers.find((e) => e.owner === 0)!,
    theirs = towers.find((e) => e.owner === 1)!;
  expect([mine.construction, theirs.construction]).toEqual([0, 0]);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();

  // Zoom in on your own tower, as the review did.
  await focus(page, mine);
  const view = page.viewportSize()!;
  await page.mouse.move(view.width / 2, view.height / 2);
  for (let i = 0; i < 12 && (await zoom(page, mine.id)) < 1.6; i++) {
    const before = await zoom(page, mine.id);
    await page.mouse.wheel(0, -200);
    // Wheel delivery can finish before Phaser draws its new camera. Wait for
    // this step (including the zoom clamp), then its completed render.
    await expect
      .poll(() => zoom(page, mine.id))
      .toBeCloseTo(Math.min(1.6, before * 1.1), 5);
    await drawnView(page);
  }
  expect(await zoom(page, mine.id)).toBeGreaterThanOrEqual(1.6);

  // A left click on the rifle alone selects the tower.
  await page.keyboard.press("Escape");
  const own = await riflePoint(page, mine.id);
  await page.mouse.click(own.x, own.y);
  await expect
    .poll(
      async () =>
        (await page.evaluate(() => window.__BAC__!.snapshot())).selected,
    )
    .toEqual([mine.id]);
  await expect(page.locator("#selection-title")).toHaveText("Sniper Tower");

  // With your Sentinels selected, a right click on the enemy rifle attacks it.
  const sentinels = (await state(page)).entities
    .filter((e) => e.owner === 0 && e.kind === "soldier")
    .map((e) => e.id);
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect
    .poll(async () =>
      (await page.evaluate(() => window.__BAC__!.snapshot())).selected.sort(),
    )
    .toEqual([...sentinels].sort());
  await focus(page, theirs);
  const enemy = await riflePoint(page, theirs.id);
  await page.mouse.click(enemy.x, enemy.y, { button: "right" });
  await expect
    .poll(async () =>
      (await state(page)).entities
        .filter((e) => sentinels.includes(e.id))
        .map((e) => e.order),
    )
    .toEqual(sentinels.map(() => ({ type: "attack", targetId: theirs.id })));
  expect(errors).toEqual([]);
});
