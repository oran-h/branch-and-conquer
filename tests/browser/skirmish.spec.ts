import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { startWithWebGL } from "./webgl";

test(
  "starts, selects, orders, produces, pauses, and resets a real skirmish",
  { tag: "@both-viewports" },
  async ({ page }, testInfo) => {
    test.setTimeout(120000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Take the field." }),
    ).toBeVisible();
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    await startWithWebGL(page);
    await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
    const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
    await page.mouse.click(hq.x, hq.y);
    await expect(page.locator("#selection-title")).toHaveText("Headquarters");
    await page.getByRole("button", { name: /Sentinel Basic combat/ }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__BAC__!.snapshot().state.entities.find((e) => e.id === 1)!
              .queue.length,
        ),
      )
      .toBe(1);
    const unit = await page.evaluate(() => ({
      screen: window.__BAC__!.screenPoint(3)!,
      entity: window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.id === 3)!,
    }));
    await page.mouse.click(unit.screen.x, unit.screen.y);
    await expect(page.locator("#selection-title")).toHaveText("Sentinel");
    await page.mouse.click(unit.screen.x + 70, unit.screen.y - 20, {
      button: "right",
    });
    await expect
      .poll(
        () =>
          page.evaluate((old) => {
            const e = window
              .__BAC__!.snapshot()
              .state.entities.find((e) => e.id === 3)!;
            return Math.hypot(e.x - old.x, e.y - old.y);
          }, unit.entity),
        // Software-rendered CI can advance the real-time simulation slowly.
        { timeout: 30000 },
      )
      .toBeGreaterThan(500);
    await expect
      .poll(
        () =>
          page.evaluate(
            () => window.__BAC__!.snapshot().state.players[0].produced,
          ),
        // Software-rendered CI can advance the real-time simulation slowly.
        { timeout: 60000 },
      )
      .toBe(1);
    await page.getByRole("button", { name: "Select combat units" }).click();
    await expect(page.locator("#selection-title")).toHaveText(
      "4 units selected",
    );
    await page.getByRole("button", { name: /^Pause/ }).click();
    await expect(
      page.getByText("MATCH PAUSED", { exact: false }),
    ).toBeVisible();
    const tick = await page.evaluate(
      () => window.__BAC__!.snapshot().state.tick,
    );
    await page.waitForTimeout(200);
    expect(
      await page.evaluate(() => window.__BAC__!.snapshot().state.tick),
    ).toBe(tick);
    await page.getByRole("button", { name: /^Resume/ }).click();
    await page.getByRole("button", { name: "How to play" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Close field manual" }).click();
    await mkdir("output/playwright", { recursive: true });
    await page.screenshot({
      path: `output/playwright/skirmish-${testInfo.project.name}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: /^Pause/ }).click();
    // Observe after the real button handler, before another animation frame.
    // Browser automation latency must not determine whether a restart is valid.
    await page.locator("#restart-match").evaluate((button) => {
      button.addEventListener(
        "click",
        () => {
          button.setAttribute(
            "data-restarted-tick",
            String(window.__BAC__!.snapshot().state.tick),
          );
        },
        { once: true },
      );
    });
    await page.getByRole("button", { name: "Restart skirmish" }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => window.__BAC__!.snapshot().state.players[0].produced,
        ),
      )
      .toBe(0);
    await expect(page.locator("#restart-match")).toHaveAttribute(
      "data-restarted-tick",
      "0",
    );
    expect(errors).toEqual([]);
  },
);
