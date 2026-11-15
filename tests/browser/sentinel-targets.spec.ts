import { expect, test, type Page } from "@playwright/test";

const PLAYER_HQ = 1;
/**
 * Screen pixels at zoom 1 from a Sentinel's feet up to a point on its chest.
 * It is farther from the feet than the 20-pixel hit radius, so only the body
 * target can accept a click there.
 */
const BODY_OFFSET = 22;

type Entity = { id: number; x: number; y: number; owner: number; kind: string };

const entities = (page: Page) =>
  page.evaluate(
    () => window.__BAC__!.snapshot().state.entities as unknown as Entity[],
  );
const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);
/**
 * Where to click each Sentinel: its feet and a point on its body. One page
 * read returns all of them with the current zoom, instead of several reads
 * per click.
 */
async function targets(page: Page, ids: number[]) {
  return page.evaluate(
    ([ids, hqId, offset]) => {
      const bac = window.__BAC__!,
        all = bac.snapshot().state.entities,
        hq = all.find((e) => e.id === hqId)!,
        other = all.find((e) => e.owner === 0 && e.kind === "soldier")!,
        zoom =
          (bac.screenPoint(hq.id)!.x - bac.screenPoint(other.id)!.x) /
          ((hq.x - other.x) * 0.04);
      return {
        zoom,
        points: ids.map((id) => {
          const feet = bac.screenPoint(id)!;
          return {
            id,
            feet,
            body: { x: feet.x, y: feet.y - offset * zoom },
          };
        }),
      };
    },
    [ids, PLAYER_HQ, BODY_OFFSET] as const,
  );
}

async function body(page: Page, id: number) {
  return (await targets(page, [id])).points[0]!.body;
}

async function start(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
}

const ownSentinels = async (page: Page) =>
  (await entities(page))
    .filter((e) => e.owner === 0 && e.kind === "soldier")
    .map((e) => e.id);

test("selects each standing Sentinel by its feet or its body at the starting zoom", async ({
  page,
}) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page);
  const sentinels = await ownSentinels(page);
  expect(sentinels.length).toBeGreaterThanOrEqual(3);

  const { zoom: scale, points } = await targets(page, sentinels);
  for (const point of points)
    for (const at of [point.feet, point.body]) {
      await page.keyboard.press("Escape");
      await expect.poll(() => selected(page)).toEqual([]);
      await page.mouse.click(at.x, at.y);
      // Neighbours stand close together: the click must pick this one.
      await expect.poll(() => selected(page)).toEqual([point.id]);
    }

  // A click above the head, outside both targets, selects nothing.
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  const top = points[0]!.feet;
  await page.mouse.click(top.x, top.y - 75 * scale);
  await page.waitForTimeout(150);
  expect(await selected(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test(
  "an attack click on an enemy Sentinel's body targets that enemy",
  { tag: "@both-viewports" },
  async ({ page }) => {
    // Up to three right-clicks, each followed by a polled check of the orders.
    test.setTimeout(60000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await start(page);
    const all = await entities(page),
      mine = all.filter((e) => e.owner === 0 && e.kind === "soldier"),
      enemies = all.filter((e) => e.owner === 1 && e.kind === "soldier");
    expect(enemies.length).toBeGreaterThanOrEqual(2);

    await page.getByRole("button", { name: "Select combat units" }).click();
    await expect
      .poll(async () => (await selected(page)).sort())
      .toEqual(mine.map((e) => e.id).sort());

    // Bring the enemy base into view with the minimap, as a player would.
    const map = await page.evaluate(() => window.__BAC__!.snapshot().state.map);
    const minimap = page.locator("#minimap"),
      box = (await minimap.boundingBox())!;
    await minimap.click({
      position: {
        x: (enemies[0]!.x / (map.width * 1000)) * box.width,
        y: (enemies[0]!.y / (map.height * 1000)) * box.height,
      },
    });

    // Each enemy in turn: a right-click on its body must target it, not a
    // neighbour standing next to it.
    for (const enemy of enemies) {
      await expect
        .poll(async () => {
          const at = await body(page, enemy.id),
            game = (await page.locator("#game").boundingBox())!;
          return (
            at.x > game.x &&
            at.x < game.x + game.width &&
            at.y > game.y &&
            at.y < game.y + game.height
          );
        })
        .toBe(true);
      const at = await body(page, enemy.id);
      await page.mouse.click(at.x, at.y, { button: "right" });
      await expect
        .poll(() =>
          page.evaluate(
            (ids) =>
              window
                .__BAC__!.snapshot()
                .state.entities.filter((e) => ids.includes(e.id))
                .map((e) => e.order),
            mine.map((e) => e.id),
          ),
        )
        .toEqual(mine.map(() => ({ type: "attack", targetId: enemy.id })));
    }
    expect(errors).toEqual([]);
  },
);
