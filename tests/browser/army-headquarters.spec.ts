import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { exploreBattlefield } from "./fog";

type Entity = {
  id: number;
  x: number;
  y: number;
  owner: number;
  kind: string;
  order: { type: string; targetId?: number };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await state(page)).entities as unknown as Entity[];
const screen = async (page: Page, id: number) =>
  (await page.evaluate((id) => window.__BAC__!.screenPoint(id), id))!;
const drawn = (page: Page) =>
  page.waitForFunction(() => window.__BAC__!.viewDrawn());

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
  await drawn(page);
}

/** Every headquarters sprite in the scene: its texture, frame and drawn size. */
const headquartersSprites = (page: Page) =>
  page.evaluate(async () => {
    const renderer = "/src/game/create-renderer.ts";
    const { battle } = await import(/* @vite-ignore */ renderer);
    return (
      battle.children.list as {
        texture?: { key: string };
        frame?: { width: number };
        displayWidth?: number;
      }[]
    )
      .filter((o) => o.texture?.key.startsWith("headquarters"))
      .map((o) => ({
        key: o.texture!.key,
        frame: o.frame!.width,
        size: Math.round(o.displayWidth!),
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  });

test("both headquarters are the army base on its yard, and selection and targeting still work around it", async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  // The red base starts unexplored, so it is not drawn yet; this case tests
  // the headquarters art and picking, not scouting (see fog.ts).
  await exploreBattlefield(page);
  const all = await entities(page);
  const blueHq = all.find((e) => e.kind === "headquarters" && e.owner === 0)!;
  const redHq = all.find((e) => e.kind === "headquarters" && e.owner === 1)!;

  // Each team's headquarters is drawn from its own baked army-base sheet.
  expect(await headquartersSprites(page)).toEqual([
    { key: "headquarters-3d-0", frame: 368, size: 339 },
    { key: "headquarters-3d-1", frame: 368, size: 339 },
  ]);

  // Clicking the bunker selects the headquarters.
  await look(page, blueHq);
  let at = await screen(page, blueHq.id);
  await page.mouse.click(at.x, at.y - 20);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");

  // A Sentinel standing beside the base is still picked, not the base.
  const sentinel = all.find((e) => e.owner === 0 && e.kind === "soldier")!;
  at = await screen(page, sentinel.id);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");

  // With the Sentinel selected, a right-click on the enemy base is an attack
  // on its headquarters.
  await look(page, redHq);
  at = await screen(page, redHq.id);
  await page.mouse.click(at.x, at.y - 20, { button: "right" });
  await expect
    .poll(
      async () =>
        (await entities(page)).find((e) => e.id === sentinel.id)!.order,
    )
    .toEqual({ type: "attack", targetId: redHq.id });

  // Screenshots: the blue base close up, and the whole map at overview zoom,
  // where the team color on each base still shows who owns it.
  await mkdir("output/playwright", { recursive: true });
  await look(page, blueHq);
  await page.screenshot({
    path: `output/playwright/army-headquarters-${testInfo.project.name}.png`,
  });
  await page.getByRole("button", { name: "Fit map", exact: true }).click();
  await drawn(page);
  await page.screenshot({
    path: `output/playwright/army-headquarters-overview-${testInfo.project.name}.png`,
  });
  expect(errors).toEqual([]);
});
