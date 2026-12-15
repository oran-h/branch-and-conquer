import { expect, test } from "@playwright/test";
import {
  closeAdvancedSetup,
  openAdvancedSetup,
  openResultDetails,
  selectBattlefield,
  startMode,
} from "./menu-helpers";

test.describe.configure({ timeout: 240_000 });

async function roster(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const state = window.__BAC__!.snapshot().state;
    return {
      opening: state.opening ?? "standard",
      // The AI may spend on tick zero before Pause is clicked. Account for
      // its paid queue instead of requiring its live wallet to stay untouched.
      reserveAndQueue: state.players.map(
        (p, owner) =>
          p.credits -
          p.gathered +
          state.entities
            .filter((e) => e.owner === owner)
            .reduce(
              (sum, e) =>
                sum + e.queue.reduce((total, job) => total + job.price, 0),
              0,
            ),
      ),
      units: [0, 1].map((owner) =>
        state.entities
          .filter((e) => e.owner === owner && e.kind !== "headquarters")
          .map((e) => e.kind),
      ),
    };
  });
}

async function recordCategory(page: import("@playwright/test").Page) {
  return page.evaluate(async () => {
    const path = "/src/records.ts";
    const { recordOf } = await import(/* @vite-ignore */ path);
    return recordOf({ ...window.__BAC__!.snapshot().state, outcome: "blue" })!
      .ruleset;
  });
}

test("opening preview follows the pointer and restores the keyboard selection", async ({
  page,
}) => {
  await page.goto("/?seed=2026");
  await openAdvancedSetup(page);
  const standard = page.getByRole("radio", { name: /^Standard/ });
  const economy = page.getByRole("radio", { name: /^Economy/ });
  const armored = page.getByRole("radio", { name: /^Armored Defense/ });
  const summary = page.locator(".opening-summary");
  const start = page.getByRole("button", { name: "Start skirmish" });
  await expect(start).toBeEnabled();

  await standard.focus();
  await page.getByText("Start with a Tank", { exact: true }).hover();
  await expect(summary).toContainText("1 Harvester · 1 Sentinel · 1 Tank");
  await expect(summary).toContainText("240 credits left");
  await expect(standard).toBeChecked();
  await expect(armored).not.toBeChecked();

  await page.locator("#advanced-setup-done").hover();
  await expect(summary).toContainText("360 credits left");
  await page.getByText("Start with a Tank", { exact: true }).hover();
  await expect(summary).toContainText("240 credits left");
  await page.keyboard.press("ArrowRight");
  await expect(economy).toBeChecked();
  await expect(economy).toBeFocused();
  await expect(summary).toContainText("2 Harvesters · 1 Sentinel");
  await expect(summary).toContainText("320 credits left");

  await closeAdvancedSetup(page);
  await expect(start).toBeVisible();
});

test("native Economy selection, symmetric deployment, restart and result replay", async ({
  page,
}, info) => {
  await page.goto("/?seed=2026");
  await openAdvancedSetup(page);
  await page.getByRole("radio", { name: /^Standard/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: /^Economy/ })).toBeChecked();
  await expect(page.locator(".skirmish-openings")).toContainText(
    "850 per army",
  );
  await expect(page.locator(".skirmish-openings")).toContainText(
    "320 credits left",
  );
  await page.screenshot({ path: info.outputPath("opening-menu.png") });
  await closeAdvancedSetup(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const initial = await roster(page);
  expect(initial.opening).toBe("economy");
  expect(initial.units).toEqual([
    ["harvester", "harvester", "soldier"],
    ["harvester", "harvester", "soldier"],
  ]);
  expect(initial.reserveAndQueue).toEqual([320, 320]);
  await page.screenshot({ path: info.outputPath("economy-start.png") });
  await page.locator("#restart-match").click();
  await page.locator("#restart-match").press("Enter");
  await expect.poll(() => roster(page)).toEqual(initial);
  // A staged terminal state exercises the native result/replay entry point.
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .find((n) => new URL(n).pathname.endsWith("/src/game/session.ts"))!;
    const { view } = await import(/* @vite-ignore */ url);
    view.state.entities = view.state.entities.filter(
      (e: { kind: string; owner: number }) =>
        e.kind !== "headquarters" || e.owner !== 1,
    );
    window.__BAC__!.advance(1);
  });
  await expect(page.locator("#result-screen")).toBeVisible();
  await openResultDetails(page);
  await expect(page.locator("#result-bests-title")).toHaveText(
    "Personal bests · Economy",
  );
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect.poll(() => roster(page)).toEqual(initial);
});

test("Armored Defense and mode isolation", async ({ page }) => {
  await page.goto("/?seed=2026");
  await openAdvancedSetup(page);
  const leaveMatch = page
    .getByRole("dialog", { name: "Leave this match?" })
    .getByRole("button", { name: "Leave match", exact: true });
  await page.getByRole("radio", { name: /^Armored Defense/ }).check();
  await closeAdvancedSetup(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const initial = await roster(page);
  expect(initial.opening).toBe("armored-defense");
  expect(initial.units).toEqual([
    ["harvester", "soldier", "tank"],
    ["harvester", "soldier", "tank"],
  ]);
  expect(initial.reserveAndQueue).toEqual([240, 240]);
  await page.locator("#pause-menu").click();
  await expect(leaveMatch).toBeVisible();
  await page.locator("#leave-match-confirm").click();
  await startMode(page, "survival");
  await page.getByRole("button", { name: /^Pause/ }).click();
  const survival = await roster(page);
  expect(survival.opening).toBe("standard");
  expect(survival.units).toEqual([
    ["harvester", "soldier", "soldier", "soldier"],
    [],
  ]);
  await page.locator("#pause-menu").click();
  await expect(page.locator("#leave-match-confirm")).toBeVisible();
  await page.locator("#leave-match-confirm").click();
  await page.locator("#menu-help-toggle").click();
  await page.locator("#start-tutorial").click();
  await expect.poll(async () => (await roster(page)).opening).toBe("standard");
  expect((await roster(page)).units[0]).toEqual([
    "harvester",
    "soldier",
    "soldier",
    "soldier",
  ]);
});

for (const opening of ["economy", "armored-defense"] as const) {
  test(`${opening} survives Save and leave, Continue and restart`, async ({
    page,
  }, info) => {
    if (info.project.name === "desktop")
      await page.setViewportSize({ width: 1440, height: 700 });
    await page.goto("/?seed=2026");
    await openAdvancedSetup(page);
    await page.locator(`input[value="${opening}"]`).check();
    await closeAdvancedSetup(page);
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.getByRole("button", { name: /^Pause/ }).click();
    await page.evaluate(() => window.__BAC__!.advance(30));
    const before = await page.evaluate(() => window.__BAC__!.snapshot().state);
    const beforeCategory = await recordCategory(page);
    await page.getByRole("button", { name: "Save and leave" }).click();
    const continued = page.getByRole("button", {
      name: /Continue saved match/,
    });
    await expect(continued).toBeVisible();
    await expect(page.locator("#change-map")).toBeEnabled();
    await selectBattlefield(page, "random");
    const layout = await page.locator("#start-screen").evaluate((el) => {
      const overlay = el.getBoundingClientRect();
      const controls = [
        ...el.querySelectorAll<HTMLElement>("button,input[type=radio]"),
      ].filter((control) => control.checkVisibility());
      return {
        height: el.clientHeight,
        scrollHeight: el.scrollHeight,
        clipped: controls
          .filter((control) => {
            const rect = control.getBoundingClientRect();
            return rect.top < overlay.top || rect.bottom > overlay.bottom;
          })
          .map((control) => control.id || control.getAttribute("value")),
      };
    });
    expect(layout.clipped).toEqual([]);
    expect(layout.scrollHeight).toBeLessThanOrEqual(layout.height);
    await page.screenshot({
      path: info.outputPath("continue-opening-menu.png"),
    });
    // New-game controls must not override the opening stored in the save.
    await openAdvancedSetup(page);
    await page.locator('input[value="standard"]').check();
    await closeAdvancedSetup(page);
    await continued.click();
    await expect(page.locator("#paused-banner")).toBeVisible({
      timeout: 30_000,
    });
    expect(await page.evaluate(() => window.__BAC__!.snapshot().state)).toEqual(
      before,
    );
    expect(await recordCategory(page)).toBe(beforeCategory);
    expect(beforeCategory).toContain(`:opening-${opening}-`);
    await page.locator("#restart-match").click();
    await page.locator("#restart-match").press("Enter");
    await expect.poll(async () => (await roster(page)).opening).toBe(opening);
    expect(await recordCategory(page)).toBe(beforeCategory);
    const restarted = await roster(page);
    expect(restarted.units).toEqual(
      before.entities
        .filter((e) => e.kind !== "headquarters")
        .reduce<string[][]>(
          (sides, e) => {
            sides[e.owner]!.push(e.kind);
            return sides;
          },
          [[], []],
        ),
    );
  });
}
