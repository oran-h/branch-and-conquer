import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

type Entity = {
  id: number;
  x: number;
  y: number;
  owner: number;
  kind: string;
  cargo: number;
  order: { type: string };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await state(page)).entities as unknown as Entity[];
const screen = async (page: Page, id: number) =>
  (await page.evaluate((id) => window.__BAC__!.screenPoint(id), id))!;
const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);

/** Moves the camera over a world point with the minimap, as a player would. */
async function look(page: Page, point: { x: number; y: number }) {
  const map = (await state(page)).map,
    minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (point.x / (map.width * 1000)) * box.width,
      y: (point.y / (map.height * 1000)) * box.height,
    },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

test("produces a Harvester 3000 Pro Max that harvests a 300-crystal load, with the Harvester's controls", async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.getByRole("button", { name: /^Pause/ }).click();

  // Harvesting units are listed under Support & Economy. The tile shows the
  // price and build time; 360 starting credits cannot afford it.
  await page.locator("#production-group-toggle-support").click();
  const button = page.locator("#produce-heavy-harvester");
  await expect(button).toContainText("Harvester 3000 Pro Max");
  await expect(button).toContainText("◆ 400");
  await expect(button).toContainText("15 sec");
  await expect(button).toBeDisabled();

  // Fixture: enough credits for one, as after a few deliveries.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.players[0].credits = 400;
  });
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.locator("#queue")).toContainText("Harvester 3000 Pro Max");
  await page.getByRole("button", { name: /^Pause/ }).click();
  const before = new Set((await entities(page)).map((e) => e.id));
  await advance(page, 310);
  const heavy = (await entities(page)).find(
    (e) => !before.has(e.id) && e.owner === 0,
  )!;
  expect(heavy.kind).toBe("heavy-harvester");
  // A new harvesting unit goes to work like a Harvester.
  expect(heavy.order.type).toBe("harvest");

  // It fills past a Harvester's 100 and reports its 300-crystal hold.
  let cargo = 0;
  for (let i = 0; i < 40 && cargo <= 100; i++) {
    await advance(page, 40);
    cargo = (await entities(page)).find((e) => e.id === heavy.id)!.cargo;
  }
  expect(cargo).toBeGreaterThan(100);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await look(page, heavy);
  const at = await screen(page, heavy.id);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText(
    "Harvester 3000 Pro Max",
  );
  await expect(page.locator(".sidebar")).toContainText("/300 carried");
  // The Harvester's Return cargo button works for it too.
  await expect(page.locator("#return-cargo")).toBeVisible();
  await expect(page.locator("#return-cargo")).toBeEnabled();

  // Drawn from its own baked sheet with the drill.
  const texture = await page.evaluate(async (id) => {
    const renderer = "/src/game/create-renderer.ts";
    const { battle } = await import(/* @vite-ignore */ renderer);
    const point = window
      .__BAC__!.snapshot()
      .state.entities.find((e: { id: number }) => e.id === id)!;
    const sprite = (
      battle.children.list as {
        texture?: { key: string };
        x: number;
        y: number;
      }[]
    ).find(
      (o) =>
        o.texture?.key.startsWith("heavy-harvester") &&
        Math.abs(o.x - point.x * 0.04) < 40,
    );
    return sprite?.texture?.key ?? null;
  }, heavy.id);
  expect(texture).toBe("heavy-harvester-3d-0");

  // Screenshot with the camera offset so the selected unit is clear of the
  // centre of the view.
  const now = (await entities(page)).find((e) => e.id === heavy.id)!;
  await look(page, { x: now.x + 2500, y: now.y + 1500 });
  await mkdir("output/playwright", { recursive: true });
  await page.screenshot({
    path: `output/playwright/heavy-harvester-${testInfo.project.name}.png`,
  });
  expect(errors).toEqual([]);
});
