import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";

// Per-category rally points (#544) through the real interface at both
// sizes: aimed with the headquarters' Infantry rally and Vehicle rally
// buttons, set by a battlefield or minimap click, used by newly produced
// units, cancelled with Escape or a right click and cleared again.

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const pause = (page: Page) =>
  page.getByRole("button", { name: /^Pause/ }).click();
const resume = async (page: Page) => {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
};
const advance = (page: Page, ticks: number) =>
  page.evaluate((n) => window.__BAC__!.advance(n), ticks);

/** The screen position of a tile's centre, from two entities' screen points. */
function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === 3)!;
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

/**
 * The explored open tile nearest `near`, with open ground all around and
 * nothing standing close, at least `apart` tiles from every tile in `avoid`.
 */
function openTile(
  page: Page,
  near: { x: number; y: number },
  avoid: { x: number; y: number }[] = [],
) {
  return page.evaluate(
    ({ near, avoid }) => {
      const s = window.__BAC__!.snapshot().state;
      const { width, height, terrain, deposits } = s.map;
      const open = (x: number, y: number) =>
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        terrain[y * width + x] === 0 &&
        s.explored[0]![y * width + x] === 1;
      let best: { x: number; y: number } | null = null,
        bestDistance = Infinity;
      for (let y = 1; y < height - 1; y++)
        for (let x = 1; x < width - 1; x++) {
          let clear = true;
          for (let dy = -1; dy <= 1 && clear; dy++)
            for (let dx = -1; dx <= 1 && clear; dx++)
              clear = open(x + dx, y + dy);
          const centre = { x: (x + 0.5) * 1000, y: (y + 0.5) * 1000 };
          const close = (p: { x: number; y: number }) =>
            Math.hypot(p.x - centre.x, p.y - centre.y) < 2500;
          if (
            !clear ||
            deposits.some(close) ||
            s.entities.some(close) ||
            avoid.some((t) => Math.hypot(t.x - x, t.y - y) < 4)
          )
            continue;
          const d = Math.hypot(x - near.x, y - near.y);
          if (d < bestDistance) [best, bestDistance] = [{ x, y }, d];
        }
      return best!;
    },
    { near, avoid },
  );
}

const hq = async (page: Page) =>
  (await snapshot(page)).entities.find((e) => e.id === 1)!;
const tileOf = (p: { x: number; y: number }) => ({
  x: Math.floor(p.x / 1000),
  y: Math.floor(p.y / 1000),
});

/** Selects the headquarters and opens its Abilities tab, where the rally buttons are. */
async function selectHeadquarters(page: Page) {
  const at = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(at.x, at.y);
  const tab = page.locator("#production-group-toggle-abilities");
  if ((await tab.getAttribute("aria-expanded")) !== "true") await tab.click();
  await expect(page.locator("#rally-infantry")).toBeVisible();
}

/** Produces one `kind` natively and returns where the new unit is sent. */
async function produce(page: Page, kind: "soldier" | "tank", group: string) {
  const toggle = page.locator(`#production-group-toggle-${group}`);
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  const before = new Set((await snapshot(page)).entities.map((e) => e.id));
  await page.locator(`#produce-${kind}`).click();
  await pause(page);
  await advance(page, DEFINITIONS[kind].buildTicks + 40);
  const unit = (await snapshot(page)).entities.find(
    (e) => !before.has(e.id) && e.kind === kind,
  )!;
  await resume(page);
  expect(unit, kind).toBeDefined();
  expect(unit.order.type).toBe("attack-move");
  return tileOf(
    (unit.order as { destination: { x: number; y: number } }).destination,
  );
}

const near = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y) <= 2;

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#start-screen")).toBeHidden();
  await pause(page);
  // Bank enough for a Tank before the run starts.
  await advance(page, 600);
  await resume(page);
  await page.waitForFunction(
    () => window.__BAC__!.viewDrawn(),
    {},
    {
      timeout: 5000,
    },
  );
});

test("sets, uses, cancels and clears the infantry and vehicle rally points on the battlefield", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await selectHeadquarters(page);
  const base = await hq(page);
  const fallback = tileOf(base.rally);
  const home = tileOf(base);
  const infantry = await openTile(page, { x: home.x + 6, y: home.y - 5 }, [
    fallback,
  ]);
  const vehicles = await openTile(page, { x: home.x + 6, y: home.y + 3 }, [
    fallback,
    infantry,
  ]);

  const aim = page.locator("#rally-infantry");
  await expect(page.locator("#rally-infantry-state")).toHaveText("Default");
  await expect(page.locator("#clear-rally-infantry")).toBeDisabled();
  await aim.click();
  await expect(aim).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#message")).toContainText("infantry rally point");
  const at = await tilePoint(page, infantry.x, infantry.y);
  await page.mouse.click(at.x, at.y);
  await expect(aim).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#message")).toHaveText(
    "Infantry rally point set.",
  );
  await expect(page.locator("#rally-infantry-state")).toHaveText("Own point");
  expect(tileOf((await hq(page)).rallyOverrides!.infantry!)).toEqual(infantry);

  // Escape cancels aiming, from the keyboard alone.
  const vehicleAim = page.locator("#rally-vehicles");
  await vehicleAim.focus();
  await page.keyboard.press("Enter");
  await expect(vehicleAim).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(vehicleAim).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#message")).toHaveText(
    "Vehicle rally point cancelled.",
  );
  await vehicleAim.click();
  const vat = await tilePoint(page, vehicles.x, vehicles.y);
  await page.mouse.click(vat.x, vat.y);
  await expect(page.locator("#rally-vehicles-state")).toHaveText("Own point");

  // New units go to their own category's point.
  expect(near(await produce(page, "soldier", "infantry"), infantry)).toBe(true);
  expect(near(await produce(page, "tank", "vehicles"), vehicles)).toBe(true);

  // Clearing sends that category back to the default rally.
  await selectHeadquarters(page);
  await page.locator("#clear-rally-infantry").click();
  await expect(page.locator("#rally-infantry-state")).toHaveText("Default");
  expect((await hq(page)).rallyOverrides).toEqual({
    vehicles: (await hq(page)).rallyOverrides!.vehicles,
  });
  expect(near(await produce(page, "soldier", "infantry"), fallback)).toBe(true);
  expect(errors).toEqual([]);
});

test("sets a vehicle rally point from the minimap without moving the camera, and a right click cancels", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await selectHeadquarters(page);
  const base = await hq(page);
  const home = tileOf(base);
  const target = await openTile(page, { x: home.x + 8, y: home.y - 2 }, [
    tileOf(base.rally),
  ]);
  const minimap = page.locator("#minimap");
  const { width, height } = (await snapshot(page)).map;
  // The drawing fills the minimap's content box, inside its border.
  const drawing = await minimap.evaluate((c) => {
    const r = c.getBoundingClientRect(),
      css = getComputedStyle(c);
    return {
      width:
        r.width -
        parseFloat(css.borderLeftWidth) -
        parseFloat(css.borderRightWidth),
      height:
        r.height -
        parseFloat(css.borderTopWidth) -
        parseFloat(css.borderBottomWidth),
    };
  });
  const position = {
    x: ((target.x + 0.5) / width) * drawing.width,
    y: ((target.y + 0.5) / height) * drawing.height,
  };
  const aim = page.locator("#rally-vehicles");

  // A right click on the minimap while aiming cancels and changes nothing.
  await aim.click();
  await minimap.click({ button: "right", position });
  await expect(aim).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#message")).toHaveText(
    "Vehicle rally point cancelled.",
  );
  const unmoved = await hq(page);
  expect(unmoved.rally).toEqual(base.rally);
  expect(unmoved.rallyOverrides).toBeUndefined();

  // A left click sets the point where it lands, and the camera stays put.
  const camera = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await aim.click();
  await minimap.click({ position });
  await expect(page.locator("#rally-vehicles-state")).toHaveText("Own point");
  expect(tileOf((await hq(page)).rallyOverrides!.vehicles!)).toEqual(target);
  const after = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  expect(Math.hypot(after.x - camera.x, after.y - camera.y)).toBeLessThan(4);
  // The minimap shows the orange vehicle flag at the point.
  await expect
    .poll(() =>
      minimap.evaluate(
        (canvas, t) => {
          const c = (canvas as HTMLCanvasElement).getContext("2d")!;
          const s = (canvas as HTMLCanvasElement).width / t.width;
          const data = c.getImageData(
            Math.max(0, (t.x + 0.5) * s - 6),
            Math.max(0, (t.y + 0.5) * s - 10),
            14,
            14,
          ).data;
          let orange = 0;
          for (let i = 0; i < data.length; i += 4)
            if (
              data[i]! > 220 &&
              Math.abs(data[i + 1]! - 0xa2) < 20 &&
              data[i + 2]! < 100
            )
              orange++;
          return orange;
        },
        { ...target, width },
      ),
    )
    .toBeGreaterThan(5);
  expect(errors).toEqual([]);
});
