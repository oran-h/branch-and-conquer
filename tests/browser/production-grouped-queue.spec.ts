import { expect, test, type Page } from "@playwright/test";
import type { view as View } from "../../apps/web/src/game/session";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";

async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    view.state.players[0].credits = 2000;
  });
}

const headquartersQueue = (page: Page) =>
  page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "headquarters")!
        .queue,
  );

test("a five-unit batch fills the queue with one row and counts down as units finish", async ({
  page,
}, info) => {
  await start(page);
  const sentinel = page.locator("#produce-soldier");
  await page.locator("#batch-5").click();
  await sentinel.click();
  const rows = page.locator("#queue .queue-item");
  await expect(page.locator("#queue-count")).toHaveText("5 / 5");
  await expect(rows.locator("strong")).toHaveText("Sentinel X5");
  await expect(sentinel).toBeDisabled();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await rows.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("grouped-queue.png") });

  for (const count of [4, 3, 2, 1, 0]) {
    const [next] = await headquartersQueue(page);
    await page.evaluate(
      (ticks) => window.__BAC__!.advance(ticks),
      next!.remaining,
    );
    await expect(page.locator("#queue-count")).toHaveText(`${count} / 5`);
    if (count === 0) await expect(rows).toHaveCount(0);
    else
      await expect(rows.locator("strong")).toHaveText(
        count === 1 ? "Sentinel" : `Sentinel X${count}`,
      );
  }
  // The command panel reclaims the empty queue's height for the roster.
  await expect(page.locator("#queue .empty-queue")).toHaveText(
    "Queue a unit to reinforce your base.",
  );
  await expect(page.locator("#queue")).toHaveClass(/\bis-empty\b/);
});

test("mixed orders retain their build order and cancel the newest order of the chosen type", async ({
  page,
}) => {
  await start(page);
  const soldier = page.locator("#produce-soldier");
  const tank = page.locator("#produce-tank");
  const infantry = page.locator("#production-group-toggle-infantry");
  const vehicles = page.locator("#production-group-toggle-vehicles");
  const pause = page.locator("#pause");
  await soldier.click();
  await vehicles.click();
  await tank.click();
  await infantry.click();
  await soldier.click();
  await vehicles.click();
  await tank.click();

  const rows = page.locator("#queue .queue-item");
  await expect(rows.locator("strong")).toHaveText(["Sentinel X2", "Tank X2"]);
  const original = await headquartersQueue(page);
  expect(original.map(({ kind }) => kind)).toEqual([
    "soldier",
    "tank",
    "soldier",
    "tank",
  ]);
  const individual = page.getByRole("button", {
    name: "Show individual orders",
  });
  await individual.press("Enter");
  await expect(rows.locator("strong")).toHaveText([
    "Sentinel",
    "Tank",
    "Sentinel",
    "Tank",
  ]);
  await expect(rows.nth(2).locator(".queue-up")).toHaveAttribute(
    "data-production-id",
    String(original[2]!.id),
  );
  await individual.press("Enter");
  await expect(rows.locator("strong")).toHaveText(["Sentinel X2", "Tank X2"]);
  const cancelSoldier = page.getByRole("button", {
    name: /^Cancel newest Sentinel/,
  });
  await expect(cancelSoldier).toHaveAccessibleName(
    `Cancel newest Sentinel · Refund ${original[2]!.price} credits`,
  );
  const balance = () =>
    page.evaluate(() => {
      const { credits, gathered } = window.__BAC__!.snapshot().state.players[0];
      return credits - gathered;
    });
  const before = await balance();
  await cancelSoldier.press("Enter");
  await expect(rows.locator("strong")).toHaveText(["Sentinel", "Tank X2"]);
  const remaining = await headquartersQueue(page);
  expect(remaining.map(({ id }) => id)).toEqual([
    original[0]!.id,
    original[1]!.id,
    original[3]!.id,
  ]);
  expect(remaining[0]!.remaining).toBeLessThanOrEqual(original[0]!.remaining);
  expect(await balance()).toBe(before + original[2]!.price);

  await page.getByRole("button", { name: /^Cancel newest Tank/ }).click();
  await infantry.click();
  await soldier.click();
  await expect(rows.locator("strong")).toHaveText(["Sentinel X2", "Tank"]);
  await pause.click();
  const queue = await headquartersQueue(page);
  const seconds = (ticks: number) => `${Math.ceil(ticks / TICKS_PER_SECOND)}s`;
  await expect(rows.locator("small")).toHaveText([
    seconds(queue[0]!.remaining),
    seconds(queue[0]!.remaining + queue[1]!.total),
  ]);

  // Simulate a finished unit waiting for a free exit without advancing the queue.
  const setFrontRemaining = (remaining: number) =>
    page.evaluate(async (remaining) => {
      const session = "/src/game/session.ts";
      const { view }: { view: typeof View } = await import(
        /* @vite-ignore */ session
      );
      const producer = view.state.entities.find(
        (e) => e.owner === 0 && e.kind === "headquarters",
      )!;
      producer.queue[0]!.remaining = remaining;
    }, remaining);
  await setFrontRemaining(0);
  await expect(rows.locator("small")).toHaveText([
    "Exit blocked",
    "Waiting for exit",
  ]);
  await setFrontRemaining(queue[0]!.remaining);

  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    queue[0]!.remaining,
  );
  await expect(rows.locator("strong")).toHaveText(["Tank", "Sentinel"]);
  expect((await headquartersQueue(page)).map(({ id }) => id)).toEqual(
    queue.slice(1).map(({ id }) => id),
  );
});
