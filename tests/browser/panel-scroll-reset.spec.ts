import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openGame, TWO_RESTART_BUDGET, ui } from "./keyboard-match";
import { clickMenuUtility } from "./menu-helpers";

/** A new match starts with the command panel and its lists at the top (#706). */

/**
 * The required sizes and the size the sidebar itself was reported at, with the
 * parts that overflow at each once the headquarters is selected. Since #861
 * the sidebar itself fits at 1440×900: the production grid scrolls instead,
 * so the selection card keeps its top row.
 */
const SIZES = [
  {
    width: 1366,
    height: 768,
    overflowing: ["production-group-body-infantry"],
  },
  {
    width: 1440,
    height: 900,
    overflowing: ["selection-panel", "production-group-body-infantry"],
  },
  {
    width: 1920,
    height: 1080,
    overflowing: ["production-group-body-infantry"],
  },
];
const [, REPORTED] = SIZES;

/**
 * Visits every production tab and returns the offset of each part of the
 * command panel that is not at the top. With `toEnd`, first scrolls each part
 * as far as it goes.
 */
function panelOffsets(
  page: Page,
  toEnd = false,
): Promise<Record<string, number>> {
  return page.evaluate((toEnd) => {
    const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
    const offsets: Record<string, number> = {};
    const tabs = sidebar.querySelectorAll<HTMLElement>(
      ".production-group-toggle",
    );
    for (const tab of tabs) {
      if (!tab.getClientRects().length) continue;
      tab.click();
      for (const part of [sidebar, ...sidebar.querySelectorAll("*")]) {
        if (!/auto|scroll/.test(getComputedStyle(part).overflowY)) continue;
        if (toEnd) part.scrollTop = part.scrollHeight;
        if (part.scrollTop > 0)
          offsets[part.id || part.classList[0]!] = part.scrollTop;
      }
    }
    // Leave the first tab open, as a new player sees the panel.
    tabs[0]!.click();
    return offsets;
  }, toEnd);
}

const running = (page: Page) =>
  page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

/** A skirmish with the headquarters selected and the whole panel scrolled. */
async function scrolledMatch(
  page: Page,
  info: TestInfo,
  overflowing = REPORTED!.overflowing,
): Promise<string[]> {
  // Each test fixes its own viewport, so a second project would only repeat it.
  test.skip(info.project.name !== "desktop", "Sizes are set by the test");
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await running(page);
  await page.keyboard.press("h");
  await expect(page.locator("#selection-title")).not.toHaveText("Your forces", {
    timeout: 30000,
  });
  const scrolled = Object.keys(await panelOffsets(page, true));
  expect(scrolled).toEqual(expect.arrayContaining(overflowing));
  return errors;
}

async function leaveForMenu(page: Page) {
  await page.locator("#pause").click();
  await page.locator("#pause-menu").click();
  await expect(page.locator("#start-screen")).toBeVisible();
}

async function expectPanelAtTop(page: Page, errors: string[]) {
  expect(await panelOffsets(page)).toEqual({});
  expect(errors).toEqual([]);
}

for (const { width, height, overflowing } of SIZES) {
  test.describe(`at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test("restarting a skirmish returns the command panel to the top", async ({
      page,
    }, info) => {
      const errors = await scrolledMatch(page, info, overflowing);
      await page.locator("#pause").click();
      await page.locator("#restart-match").click();
      await page.locator("#restart-match").press("Enter");
      await ui(page.locator("#paused-banner")).toBeHidden();
      await running(page);
      await expectPanelAtTop(page, errors);
    });

    test("a skirmish started from the main menu opens with the panel at the top", async ({
      page,
    }, info) => {
      const errors = await scrolledMatch(page, info, overflowing);
      await leaveForMenu(page);
      await page.getByRole("button", { name: "Start skirmish" }).click();
      await running(page);
      await expectPanelAtTop(page, errors);
    });
  });
}

test.describe("other behaviour", () => {
  test.use({
    viewport: { width: REPORTED!.width, height: REPORTED!.height },
  });

  test("the tutorial opens with the panel at the top after an earlier match", async ({
    page,
  }, info) => {
    const errors = await scrolledMatch(page, info);
    await leaveForMenu(page);
    await clickMenuUtility(page, "help", "start-tutorial");
    await expect(page.getByRole("region", { name: "Tutorial" })).toContainText(
      "STEP 1 OF",
      { timeout: 30000 },
    );
    await expectPanelAtTop(page, errors);
  });

  test("continuing a saved match opens with the panel at the top", async ({
    page,
  }, info) => {
    const errors = await scrolledMatch(page, info);
    await page.locator("#pause").click();
    await page.getByRole("button", { name: "Save and leave" }).click();
    await page.getByRole("button", { name: /Continue saved match/ }).click();
    await ui(page.locator("#paused-banner")).toBeVisible();
    await expectPanelAtTop(page, errors);
  });

  test("a panel scrolled by keyboard focus behind the menu still opens at the top", async ({
    page,
  }, info) => {
    const errors = await scrolledMatch(page, info);
    await leaveForMenu(page);
    // The menu covers the panel from the mouse, but Shift+Tab can reach it.
    const scrolledBehindMenu = () =>
      page.evaluate(() =>
        [...document.querySelectorAll(".sidebar, .sidebar *")].some(
          (part) => part.scrollTop > 0,
        ),
      );
    for (let press = 0; press < 80; press++) {
      if (await scrolledBehindMenu()) break;
      await page.keyboard.press("Shift+Tab");
    }
    expect(await scrolledBehindMenu()).toBe(true);
    await page.locator("#start").click();
    await running(page);
    await expectPanelAtTop(page, errors);
  });

  test("pausing and resuming the same match keeps the player's scrolling", async ({
    page,
  }, info) => {
    const errors = await scrolledMatch(page, info);
    // The three scroll areas, not the one-line detail text, whose overflow
    // changes with hover and focus.
    const scrollAreas = async () => {
      const offsets = await panelOffsets(page);
      return REPORTED!.overflowing.map((part) => offsets[part]);
    };
    const before = await scrollAreas();
    await page.locator("#pause").click();
    await page.locator("#pause-resume").click();
    const tick = await page.evaluate(
      () => window.__BAC__!.snapshot().state.tick,
    );
    // Long enough for many ordinary panel updates.
    await page.waitForFunction(
      (tick) => window.__BAC__!.snapshot().state.tick > tick + 30,
      tick,
    );
    expect(await scrollAreas()).toEqual(before);
    expect(errors).toEqual([]);
  });

  test("the reset leaves dialogs and keyboard focus alone", async ({
    page,
  }, info) => {
    const errors = await scrolledMatch(page, info);
    await page.locator("#help").click();
    const outcome = await page.evaluate(async () => {
      const path = "/src/ui/panel-scroll.ts";
      const { resetPanelScroll } = (await import(
        /* @vite-ignore */ path
      )) as typeof import("../../apps/web/src/ui/panel-scroll");
      const dialog = document.querySelector("dialog[open]")!;
      const list = [dialog, ...dialog.querySelectorAll("*")].find(
        (part) =>
          /auto|scroll/.test(getComputedStyle(part).overflowY) &&
          part.scrollHeight > part.clientHeight,
      )!;
      list.scrollTop = 40;
      const focused = document.activeElement;
      resetPanelScroll();
      return {
        dialogOffset: list.scrollTop,
        keptDialogFocus: document.activeElement === focused,
      };
    });
    expect(outcome).toEqual({ dialogOffset: 40, keptDialogFocus: true });

    await page.keyboard.press("Escape");
    const keptPanelFocus = await page.evaluate(async () => {
      const path = "/src/ui/panel-scroll.ts";
      const { resetPanelScroll } = (await import(
        /* @vite-ignore */ path
      )) as typeof import("../../apps/web/src/ui/panel-scroll");
      const button = document.querySelector<HTMLElement>("#select-army")!;
      button.focus();
      resetPanelScroll();
      return document.activeElement === button;
    });
    expect(keptPanelFocus).toBe(true);
    expect(errors).toEqual([]);
  });
});
