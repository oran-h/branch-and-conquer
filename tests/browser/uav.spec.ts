import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";

// The UAV (#589) through the real interface at both sizes: produced from
// the Vehicles & Siege group, selected by a click on its lifted body, its
// munitions and Return to rearm state shown, and a right click that sends
// it to an area it then circles.

const UAV = DEFINITIONS.uav;
/** Screen pixels at zoom 1 its body is drawn above its position. */
const ALTITUDE = 64;

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const drawn = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => window.__BAC__!.viewDrawn()))
    .toBe(true);
const pause = (page: Page) =>
  page.getByRole("button", { name: /^Pause/ }).click();
const resume = async (page: Page) => {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
};

/** The current camera zoom, from two blue entities' drawn distance. */
const zoom = (page: Page) =>
  page.evaluate(() => {
    const g = window.__BAC__!;
    const s = g.snapshot().state;
    const a = s.entities.find((e) => e.id === 1)!;
    const b = s.entities.find((e) => e.id === 3)!;
    return (g.screenPoint(3)!.x - g.screenPoint(1)!.x) / ((b.x - a.x) * 0.04);
  });

/** Centres the view on a world point with a native minimap click. */
async function focus(page: Page, at: { x: number; y: number }) {
  const map = (await snapshot(page)).map;
  const minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (at.x / (map.width * 1000)) * box.width,
      y: (at.y / (map.height * 1000)) * box.height,
    },
  });
  await drawn(page);
}

test("produces a UAV, shows its munitions and sends it to circle an area", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await pause(page);
  await resume(page);
  await drawn(page);

  // Bank enough for it, then buy it natively from the headquarters.
  await pause(page);
  await page.evaluate(() => window.__BAC__!.advance(900));
  await resume(page);
  await page.locator("#home").click();
  const group = page.locator("#production-group-toggle-vehicles");
  if ((await group.getAttribute("aria-expanded")) !== "true")
    await group.click();
  const produce = page.locator("#produce-uav");
  await expect(produce).toContainText(`◆ ${UAV.cost}`);
  await produce.click();
  await pause(page);
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    UAV.buildTicks + 60,
  );
  const uav = (await snapshot(page)).entities.find(
    (e) => e.kind === "uav" && e.owner === 0,
  )!;
  expect(uav).toBeDefined();
  expect(uav.uav?.munitions).toBe(UAV.munitions!.load);
  await resume(page);

  // Select it by a click on its body, drawn high above its position.
  await focus(page, uav);
  await pause(page);
  const z = await zoom(page);
  const at = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    uav.id,
  );
  await resume(page);
  await page.mouse.click(at.x, at.y - ALTITUDE * z);
  await expect(page.locator("#selection-title")).toHaveText("UAV");
  await expect(page.locator("#selection-description")).toContainText(
    `Munitions ${UAV.munitions!.load}/${UAV.munitions!.load}`,
  );
  const rearm = page.locator("#rearm");
  await expect(rearm).toBeVisible();
  await expect(rearm).toBeDisabled();
  await expect(rearm).toHaveAttribute("title", "The UAV is fully armed.");

  // A right click on open ground sends it there, and it circles that point.
  const now = (await snapshot(page)).entities.find((e) => e.id === uav.id)!;
  const here = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    uav.id,
  );
  const target = { x: here.x + 120 * z, y: here.y };
  await page.mouse.click(target.x, target.y, { button: "right" });
  await expect
    .poll(async () => {
      const e = (await snapshot(page)).entities.find((x) => x.id === uav.id)!;
      return e.order.type;
    })
    .toBe("move");
  await pause(page);
  await page.evaluate(() => window.__BAC__!.advance(300));
  const after = (await snapshot(page)).entities.find((e) => e.id === uav.id)!;
  expect(after.order.type).toBe("idle");
  expect(after.uav?.loiter).not.toBeNull();
  // The point it circles is east of where it was, by about 3 tiles.
  expect(after.uav!.loiter!.x - now.x).toBeGreaterThan(1500);
  expect(
    Math.hypot(after.x - after.uav!.loiter!.x, after.y - after.uav!.loiter!.y),
  ).toBeLessThan(3300);

  // Return to rearm, then Stop, before the rearm begins (the review of #593):
  // Stop must call it back to its circle rather than only be acknowledged.
  // Fourteen of fifteen is a staged fixture; the two clicks are native.
  await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: {
        state: { entities: { id: number; uav?: { munitions: number } }[] };
      };
    };
    view.state.entities.find((e) => e.id === id)!.uav!.munitions = 14;
  }, uav.id);
  // The panel refreshes on live frames, and the pause banner covers the
  // buttons: click both while the game runs, well before the long flight
  // home could end, then pause and step.
  await resume(page);
  await expect(page.locator("#rearm")).toBeEnabled();
  await page.locator("#rearm").click();
  await expect
    .poll(async () => {
      const e = (await snapshot(page)).entities.find((x) => x.id === uav.id)!;
      return e.uav!.returning && e.uav!.rearmUntil === null;
    })
    .toBe(true);
  // While it flies home it is committed: the idle count and Shift+G leave it
  // out (the second review of #593, with #595's idle selection).
  const idleOthers = async () =>
    (await snapshot(page)).entities.filter(
      (e) =>
        e.owner === 0 &&
        e.health > 0 &&
        e.id !== uav.id &&
        e.order.type === "idle" &&
        DEFINITIONS[e.kind].behavior === "combat" &&
        e.kind !== "harvester",
    ).length;
  const counted = async () =>
    Number(await page.locator("#idle-combat-count").innerText());
  await expect.poll(counted).toBe(await idleOthers());
  await page.keyboard.press("Shift+G");
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).not.toContain(uav.id);
  // Shift+G changed the selection to the others: select the UAV again.
  const here2 = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    uav.id,
  );
  await page.mouse.click(here2.x, here2.y - ALTITUDE * z);
  await expect(page.locator("#selection-title")).toHaveText("UAV");
  await page.locator("#more-orders-toggle").click();
  await page.locator("#stop").click();
  await expect.poll(counted).toBe((await idleOthers()) + 1);
  await pause(page);
  await page.evaluate(() => window.__BAC__!.advance(8));
  const stopped = (await snapshot(page)).entities.find((e) => e.id === uav.id)!;
  expect(stopped.uav).toMatchObject({
    returning: false,
    rearmUntil: null,
    munitions: 14,
  });
  expect(errors).toEqual([]);
});
