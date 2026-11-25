import { expect, test } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";
import type { view as View } from "../../apps/web/src/game/session";

test("shows cumulative queue times and updates after cancellation", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Give the player enough credits to queue several different units.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    view.state.players[0].credits = 2000;
  });
  await page.locator("#produce-soldier").click();
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#produce-tank").click();
  await page.locator("#production-group-toggle-support").click();
  await page.locator("#produce-harvester").click();

  const rows = page.locator("#queue .queue-item");
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const statuses = rows.locator("small");
  const expected = await page.evaluate(
    ({ ticks }) => {
      const queue = window
        .__BAC__!.snapshot()
        .state.entities.find(
          (entity) => entity.owner === 0 && entity.kind === "headquarters",
        )!.queue;
      let running = 0;
      return queue.map((item, index) => {
        running += index === 0 ? item.remaining : item.total;
        return `${Math.ceil(running / ticks)}s`;
      });
    },
    { ticks: TICKS_PER_SECOND },
  );
  await expect(statuses).toHaveText(expected);
  await page.waitForTimeout(100);
  await expect(statuses).toHaveText(expected); // paused clock does not tick

  // Cancelling the middle unit changes the ETA of the last unit.
  // Resume briefly to allow the normal cancel command to be processed.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await rows.nth(1).locator(".queue-cancel").click();
  await expect(rows).toHaveCount(2);
  await expect(rows.locator("strong")).toHaveText([
    DEFINITIONS.soldier.name,
    DEFINITIONS.harvester.name,
  ]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const afterCancel = await page.evaluate((ticks) => {
    const queue = window
      .__BAC__!.snapshot()
      .state.entities.find(
        (entity) => entity.owner === 0 && entity.kind === "headquarters",
      )!.queue;
    let running = 0;
    return queue.map((item, index) => {
      running += index === 0 ? item.remaining : item.total;
      return `${Math.ceil(running / ticks)}s`;
    });
  }, TICKS_PER_SECOND);
  await expect(statuses).toHaveText(afterCancel);
});

test("blocked exits do not promise later completion", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();

  // Stage a blocked exit via the same authoritative queue the UI reads.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const hq = view.state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "headquarters",
    )!;
    hq.queue = [
      { id: 1001, kind: "soldier", total: 100, remaining: 0, price: 90 },
      {
        id: 1002,
        kind: "harvester",
        total: 200,
        remaining: 200,
        price: 220,
      },
    ];
  });
  await expect(page.locator("#queue .queue-item small")).toHaveText([
    "Exit blocked",
    "Waiting for exit",
  ]);
  // A finished unit waiting at a blocked exit refunds its full price (#89).
  await expect(
    page.locator("#queue .queue-item").first().locator(".queue-cancel"),
  ).toHaveAttribute(
    "aria-label",
    `Cancel Sentinel · Refund ${DEFINITIONS.soldier.cost} credits`,
  );
});
