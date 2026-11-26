import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";

// The Troop Transport (#392) through the real interface at both sizes: bought
// from the Vehicles & Siege group, a Sentinel sent aboard by a right click on
// it, the Unload button shown with who is aboard, and the Sentinel put back
// on the field by a click on Unload.

const JEEP = DEFINITIONS["troop-transport"];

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
const advance = (page: Page, ticks: number) =>
  page.evaluate((n) => window.__BAC__!.advance(n), ticks);
const point = (page: Page, id: number) =>
  page.evaluate((i) => window.__BAC__!.screenPoint(i)!, id);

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

test("buys a Troop Transport, boards a Sentinel with a right click and unloads it", async ({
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
  await advance(page, 600);
  await resume(page);
  await page.locator("#home").click();
  const group = page.locator("#production-group-toggle-vehicles");
  if ((await group.getAttribute("aria-expanded")) !== "true")
    await group.click();
  const produce = page.locator("#produce-troop-transport");
  await expect(produce).toContainText(`◆ ${JEEP.cost}`);
  await produce.click();
  await pause(page);
  await advance(page, JEEP.buildTicks + 60);
  const state = await snapshot(page);
  const jeep = state.entities.find(
    (e) => e.kind === "troop-transport" && e.owner === 0,
  )!;
  expect(jeep).toBeDefined();
  const crew = state.entities
    .filter((e) => e.kind === "soldier" && e.owner === 0)
    .sort(
      (a, b) =>
        Math.hypot(a.x - jeep.x, a.y - jeep.y) -
        Math.hypot(b.x - jeep.x, b.y - jeep.y),
    )[0]!;
  await focus(page, jeep);
  await resume(page);
  const population = (await page.locator("#population").textContent())!;

  // Select the nearest Sentinel by a click, then right click the transport.
  const soldierAt = await point(page, crew.id);
  await page.mouse.click(soldierAt.x, soldierAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");
  const jeepAt = await point(page, jeep.id);
  await page.mouse.click(jeepAt.x, jeepAt.y, { button: "right" });
  await expect
    .poll(async () => {
      const s = await snapshot(page);
      return s.entities.find((e) => e.id === jeep.id)?.passengers?.length ?? 0;
    })
    .toBe(1);
  await pause(page);
  const aboard = await snapshot(page);
  await resume(page);
  // Riding frees no population slot: the counter keeps counting the squad.
  await expect(page.locator("#population")).toHaveText(population);
  await pause(page);
  expect(aboard.entities.some((e) => e.id === crew.id)).toBe(false);
  expect(
    aboard.entities.find((e) => e.id === jeep.id)!.passengers![0]!.id,
  ).toBe(crew.id);

  // Select the transport: its panel says who is aboard and Unload is enabled.
  await resume(page);
  const again = await point(page, jeep.id);
  await page.mouse.click(again.x, again.y);
  await expect(page.locator("#selection-title")).toHaveText("Troop Transport");
  await expect(page.locator("#selection-description")).toContainText(
    `Sentinels aboard 1/${JEEP.transport!.capacity}`,
  );
  const unload = page.locator("#unload");
  await expect(unload).toBeEnabled();
  await expect(page.locator("#unload-detail")).toHaveText("1 aboard");
  await unload.click();
  await pause(page);
  await advance(page, 2);
  await resume(page);
  await expect(page.locator("#population")).toHaveText(population);
  await pause(page);
  const after = await snapshot(page);
  const out = after.entities.find((e) => e.id === crew.id)!;
  expect(out).toBeDefined();
  expect(out.owner).toBe(0);
  expect(out.order.type).toBe("idle");
  expect(
    after.entities.find((e) => e.id === jeep.id)!.passengers,
  ).toBeUndefined();
  expect(errors).toEqual([]);
});
