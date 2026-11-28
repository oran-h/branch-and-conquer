import { expect, test } from "@playwright/test";

test("a full event feed leaves headquarters access clear in the lower-left", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Stage presentation data only: four recent events at headquarters. The
  // authoritative match, selection, camera input and production stay real.
  await page.evaluate(async () => {
    const feedPath = "/src/game/event-feed.ts";
    const panelPath = "/src/ui/event-feed-panel.ts";
    const { eventFeed } = await import(/* @vite-ignore */ feedPath);
    const { updateEventFeed } = await import(/* @vite-ignore */ panelPath);
    const state = window.__BAC__!.snapshot().state;
    const hq = state.entities.find((entity) => entity.id === 1)!;
    eventFeed.reset();
    eventFeed.record(state);
    state.events = [2, 3, 4, 5].map((entityId) => ({
      type: "destroyed" as const,
      tick: state.tick,
      entityId,
      owner: 0 as const,
      from: { x: hq.x, y: hq.y },
      to: { x: hq.x, y: hq.y },
    }));
    state.tick++;
    eventFeed.record(state);
    updateEventFeed();
  });

  const panel = page.locator("#event-feed");
  await expect(panel.locator("button")).toHaveCount(4);
  const battlefield = (await page.locator(".battlefield").boundingBox())!;
  const heading = (await page.locator(".map-heading").boundingBox())!;
  const feed = (await panel.boundingBox())!;
  const home = (await page.locator("#home").boundingBox())!;
  expect(feed.x - battlefield.x).toBeLessThan(battlefield.width / 3);
  expect(feed.y - battlefield.y).toBeLessThan(battlefield.height / 3);
  expect(feed.y).toBeGreaterThanOrEqual(heading.y + heading.height);
  expect(home.y - battlefield.y).toBeGreaterThan(battlefield.height / 2);

  // This is where the full feed used to intercept battlefield clicks.
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
      { x: home.x + 80, y: home.y - 45 },
    ),
  ).toBe("CANVAS");

  const hq = (await page.evaluate(() => window.__BAC__!.screenPoint(1)))!;
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#produce-soldier").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window
            .__BAC__!.snapshot()
            .state.entities.find((entity) => entity.id === 1)!.queue.length,
      ),
    )
    .toBe(1);

  // Rows remain interactive after relocation: pan away, then jump back.
  const minimap = page.locator("#minimap");
  const map = (await minimap.boundingBox())!;
  await minimap.click({
    position: { x: map.width * 0.85, y: map.height * 0.4 },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await panel.locator("button").first().click();
  await expect(page.locator("#message")).toHaveText(
    "Press B to return to your previous view.",
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const returned = (await page.evaluate(() => window.__BAC__!.screenPoint(1)))!;
  expect(returned.x).toBeGreaterThan(battlefield.x);
  expect(returned.x).toBeLessThan(battlefield.x + battlefield.width);
  expect(returned.y).toBeGreaterThan(battlefield.y);
  expect(returned.y).toBeLessThan(battlefield.y + battlefield.height);
  await page.mouse.click(returned.x, returned.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  // Main's expandable history must still accept pointer input inside the
  // relocated container, whose heading and gaps pass through to the canvas.
  const history = page.locator("#event-history");
  await history.locator("summary").click();
  await expect(page.locator("#event-history-details")).toHaveAttribute(
    "open",
    "",
  );
  await expect(history.locator("ol button")).toHaveCount(4);
  await page.locator("#event-history-filter").selectOption("economy");
  await expect(page.locator("#event-history-empty")).toBeVisible();
  await page.locator("#event-history-filter").selectOption("all");
  await expect(history.locator("ol button")).toHaveCount(4);
  await history.locator("ol button").first().click();
  await expect(page.locator("#message")).toHaveText(
    "Press B to return to your previous view.",
  );
  await page.screenshot({ path: info.outputPath("event-feed-upper-left.png") });
  expect(errors).toEqual([]);
});
