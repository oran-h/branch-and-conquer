import { expect, test } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, openGame } from "./keyboard-match";

test("queue controls reorder waiting units without touching active production", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const {
      view,
    }: {
      view: typeof import("../../apps/web/src/game/session").view;
    } = await import(/* @vite-ignore */ path);
    const hq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    hq.queue = [
      { id: 901, kind: "tank", price: 300, total: 300, remaining: 290 },
      { id: 902, kind: "soldier", price: 50, total: 100, remaining: 100 },
      { id: 903, kind: "harvester", price: 200, total: 180, remaining: 180 },
    ];
    view.state.nextProductionId = 904;
  });
  const order = () =>
    page.evaluate(() => {
      const state = window.__BAC__!.snapshot().state;
      return state.entities
        .find((e) => e.owner === 0 && e.kind === "headquarters")!
        .queue.map((item) => item.id);
    });

  const activeUp = page.locator(".queue-item").first().locator(".queue-up");
  const waitingUp = page.locator(".queue-item").nth(2).locator(".queue-up");
  await expect(waitingUp).toBeEnabled();
  await expect(activeUp).toBeDisabled();
  await expect(
    page.locator(".queue-item").nth(1).locator(".queue-up"),
  ).toBeDisabled();

  await waitingUp.click();
  await expect.poll(order).toEqual([901, 903, 902]);
  await expect(page.locator(".queue-item strong")).toHaveText([
    "Tank",
    "Harvester",
    "Sentinel",
  ]);
  await expect(
    page.locator(".queue-item").nth(1).locator(".queue-down"),
  ).toBeEnabled();
  // The same unit can move back down, preserving its queue identity.
  await page.locator(".queue-item").nth(1).locator(".queue-down").click();
  await expect.poll(order).toEqual([901, 902, 903]);

  const data = await page.evaluate(() => {
    const hq = window
      .__BAC__!.snapshot()
      .state.entities.find((e) => e.owner === 0 && e.kind === "headquarters")!;
    return hq.queue.map((item) => ({ id: item.id, remaining: item.remaining }));
  });
  expect(data[0]!.id).toBe(901);
  expect(data[0]!.remaining).toBeGreaterThan(0);
  expect(data[1]).toEqual({ id: 902, remaining: 100 });
  expect(data[2]).toEqual({ id: 903, remaining: 180 });
  expect(errors).toEqual([]);
});

test("a full queue keeps native keyboard focus through repeated moves and a boundary", async ({
  page,
}, info) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const {
      view,
    }: {
      view: typeof import("../../apps/web/src/game/session").view;
    } = await import(/* @vite-ignore */ path);
    const hq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    hq.queue = [
      { id: 901, kind: "tank", price: 300, total: 900, remaining: 890 },
      { id: 902, kind: "soldier", price: 50, total: 100, remaining: 100 },
      { id: 903, kind: "harvester", price: 200, total: 180, remaining: 180 },
      { id: 904, kind: "medic", price: 120, total: 100, remaining: 100 },
      { id: 905, kind: "grenadier", price: 140, total: 100, remaining: 100 },
    ];
    view.state.nextProductionId = 906;
    // Exercise the production layout's minimum at both viewport sizes.
    document.getElementById("queue")!.style.maxHeight = "48px";
  });
  const queue = page.locator("#queue");
  const ids = () =>
    queue
      .locator(".queue-cancel")
      .evaluateAll((buttons) =>
        buttons.map((button) =>
          Number(button.getAttribute("data-production-id")),
        ),
      );
  const earlier = queue.locator('.queue-up[data-production-id="904"]');
  const later = queue.locator('.queue-down[data-production-id="904"]');
  await expect(page.locator("#queue-count")).toHaveText("5 / 5");
  await expect(queue).toHaveCSS("height", "48px");
  await queue.locator('.queue-cancel[data-production-id="903"]').focus();
  await page.keyboard.press("Tab");
  await expect(earlier).toBeFocused();
  await expect(earlier).toBeInViewport();

  await page.keyboard.press("Enter");
  await expect.poll(ids).toEqual([901, 902, 904, 903, 905]);
  await expect(earlier).toHaveAttribute("data-adjacent-id", "902");
  await expect(earlier).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(ids).toEqual([901, 904, 902, 903, 905]);
  await expect(earlier).toBeDisabled();
  await expect(later).toBeFocused();
  await expect(later).toBeInViewport();
  const clearOfEta = await later.evaluate((button) => {
    const eta = button.closest(".queue-item")!.querySelector("small")!;
    const style = getComputedStyle(button);
    const focusRight =
      button.getBoundingClientRect().right +
      parseFloat(style.outlineWidth) +
      parseFloat(style.outlineOffset);
    return focusRight <= eta.getBoundingClientRect().left;
  });
  expect(clearOfEta).toBe(true);
  await page
    .locator(".sidebar")
    .screenshot({ path: info.outputPath("queue-focus-at-minimum.png") });

  // A normal click scrolls the last row into view and still reaches its arrow.
  await queue.locator('.queue-up[data-production-id="905"]').click();
  await expect.poll(ids).toEqual([901, 904, 902, 905, 903]);
  await expect(errors).toEqual([]);
});
