import { expect, test, type Page } from "@playwright/test";
import {
  DEFINITIONS,
  HARVESTER_PRICE_STEP,
} from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";

// Issue #278: the first two harvest units cost their base price, each further
// one costs HARVESTER_PRICE_STEP more. The player starts with one Harvester.
const BASE = DEFINITIONS.harvester.cost;
const STEP = HARVESTER_PRICE_STEP;

type QueueItem = {
  id: number;
  kind: string;
  remaining: number;
  total: number;
  price: number;
};

const blueQueue = (page: Page) =>
  page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "headquarters")!
        .queue as unknown as QueueItem[],
  );

/** The cost shown on a production tile, as "◆ 320" or "◆320". */
const shownCost = (price: number) => new RegExp(`^◆\\s?${price}$`);

test("the Harvester button shows the escalating price and a cancel refunds what was paid", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  // Fixture: enough credits for several Harvesters, as later in a match.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    view.state.players[0].credits = 2000;
  });

  // Select the headquarters with a native click on the battlefield.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-support").click();
  const button = page.locator("#produce-harvester");
  const cost = button.locator(".unit-cost");
  const heavyCost = page.locator("#produce-heavy-harvester .unit-cost");

  // One Harvester owned: the next costs the base price.
  await expect(cost).toHaveText(shownCost(BASE));
  await expect(heavyCost).toHaveText(
    shownCost(DEFINITIONS["heavy-harvester"].cost),
  );
  await expect(button).toBeEnabled();
  await button.click();
  const rows = page.locator("#queue .queue-item");
  await expect(rows).toHaveCount(1);
  // One owned plus one queued: the next is the third and costs one step more.
  await expect(cost).toHaveText(shownCost(BASE + STEP));
  await expect(heavyCost).toHaveText(
    shownCost(DEFINITIONS["heavy-harvester"].cost + STEP),
  );
  await expect(button).toHaveAttribute(
    "title",
    new RegExp(`\\b${BASE + STEP}\\b`),
  );
  await button.click();
  await expect(rows).toHaveCount(2);
  await expect(cost).toHaveText(shownCost(BASE + 2 * STEP));

  // The rows show refunds of what each order was charged.
  await page.getByRole("button", { name: /^Pause/ }).click();
  const queue = await blueQueue(page);
  expect(queue.map((item) => [item.kind, item.price])).toEqual([
    ["harvester", BASE],
    ["harvester", BASE + STEP],
  ]);
  const active = queue[0]!;
  await expect(rows.nth(0).locator(".queue-cancel")).toHaveAccessibleName(
    `Cancel Harvester · Refund ${Math.floor((BASE * active.remaining) / active.total)} credits`,
  );
  await expect(rows.nth(1).locator(".queue-cancel")).toHaveAccessibleName(
    `Cancel Harvester · Refund ${BASE + STEP} credits`,
  );
  await page.locator("#queue").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("harvester-price-queue.png") });

  // Cancelling the 320 order returns 320 and lowers the next price again.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await rows.nth(1).locator(".queue-cancel").click();
  await expect(rows).toHaveCount(1);
  await expect(cost).toHaveText(shownCost(BASE + STEP));
  await rows.nth(0).locator(".queue-cancel").click();
  await expect(rows).toHaveCount(0);
  await expect(cost).toHaveText(shownCost(BASE));
  await page.screenshot({ path: info.outputPath("harvester-price-reset.png") });
  expect(errors).toEqual([]);
});
