import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openGame, TWO_RESTART_BUDGET } from "./keyboard-match";

/** Crash screen (#793): a failed frame stops the match safely and offers a way on. */

const KEY = "bac-recovery";
const stored = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), KEY);
const tick = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state.tick);
const crashDialog = (page: Page) =>
  page.getByRole("dialog", { name: "The match stopped because of an error" });

/** Changes browser session state the way a broken tick might. */
async function setView(
  page: Page,
  change: { tickBy?: number; paused?: boolean; outcome?: string },
) {
  await page.evaluate(async (change) => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    if (change.tickBy) view.state.tick += change.tickBy;
    if (change.paused !== undefined) view.paused = change.paused;
    if (change.outcome) view.state.outcome = change.outcome;
  }, change);
}

async function startPaused(page: Page) {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 0);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  // Recovery claims its browser lock asynchronously. Let begin() establish
  // nextTick before the caller jumps the synthetic checkpoint cadence.
  const writer = page.locator("#enable-recovery");
  await expect(writer).toHaveCount(1);
  await expect
    .poll(async () => {
      const locks = await page.evaluate(() => navigator.locks.query());
      return locks.held?.some((lock) => lock.name === "bac-recovery-owner");
    })
    .toBe(true);
  await expect(writer).toBeHidden();
}

test("a crash in the match loop holds the match, keeps the checkpoint intact, and resumes from it", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await startPaused(page);

  // Reach the automatic checkpoint cadence without a real-time minute.
  await setView(page, { tickBy: 1200, paused: false });
  await expect.poll(() => stored(page)).not.toBeNull();
  const saved = (await stored(page))!;
  // The match keeps running after the save, so read the checkpoint's own tick.
  const savedTick: number = JSON.parse(JSON.parse(saved).save).tick;

  await page.evaluate(() => window.__BAC__!.crashNextFrame());
  const dialog = crashDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Test crash requested by a browser test");
  await expect(dialog).toContainText("Last automatic checkpoint:");
  const recover = dialog.getByRole("button", { name: "Load last checkpoint" });
  await expect(recover).toBeFocused();

  // Escape must not close the dialog into a frozen battlefield.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();

  // The match is held: no further ticks run.
  const frozen = await tick(page);
  await page.waitForTimeout(400);
  expect(await tick(page)).toBe(frozen);

  // Even if the broken state later looks due for a save, or finished, the
  // stored checkpoint is neither replaced nor removed.
  await setView(page, { tickBy: 3600, outcome: "red" });
  await page.waitForTimeout(600); // More than two recovery polls.
  expect(await stored(page)).toBe(saved);

  // Diagnostics carry the error.
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download diagnostics" }).click();
  const file = await (await download).path();
  const report = JSON.parse(await readFile(file, "utf8"));
  expect(report.formatVersion).toBe(1);
  expect(report.error).toMatchObject({
    where: "match loop",
    message: "Test crash requested by a browser test",
  });

  const href = await dialog
    .getByRole("link", { name: "Report a bug" })
    .getAttribute("href");
  const query = new URL(href!).searchParams;
  expect(query.get("template")).toBe("bug.yml");
  expect(query.get("title")).toContain("Crash: Test crash requested");

  // Loading the checkpoint returns a playable match at its tick.
  await recover.click();
  await expect(dialog).toBeHidden();
  expect(await tick(page)).toBe(savedTick);
  await setView(page, { paused: false });
  await page.waitForFunction(
    (from) => window.__BAC__!.snapshot().state.tick > from,
    savedTick,
  );
  expect(errors).toEqual([]);
});

test("an error outside a match offers only the way back to the menu", async ({
  page,
}) => {
  const errors = await openGame(page);
  await page.evaluate(() => {
    window.setTimeout(() => {
      throw new Error("menu failure");
    });
  });
  const dialog = crashDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Error: menu failure");
  await expect(
    dialog.getByRole("button", { name: "Load last checkpoint" }),
  ).toBeHidden();
  const menu = dialog.getByRole("button", { name: "Return to main menu" });
  await expect(menu).toBeFocused();
  await menu.click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#start-screen")).toBeVisible();
  // The browser still reports the error itself; nothing is suppressed.
  expect(errors).toEqual(["menu failure"]);
});

test("without a checkpoint the dialog says so, and a new match runs after returning to the menu", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 0);
  await page.evaluate(() => window.__BAC__!.crashNextFrame());
  const dialog = crashDialog(page);
  await expect(dialog).toContainText(
    "No usable automatic checkpoint is available for this match.",
  );
  await dialog.getByRole("button", { name: "Return to main menu" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 5);
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

/** Writes recovery bytes directly, as a damaged or older entry would be. */
async function storeRecovery(page: Page, text: string | null) {
  await page.evaluate(
    ({ key, value }) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    },
    { key: KEY, value: text },
  );
}

test("a damaged or incompatible stored checkpoint is never offered, and the dialog stays usable (#798 review)", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await startPaused(page);
  await setView(page, { tickBy: 1200, paused: false });
  await expect.poll(() => stored(page)).not.toBeNull();
  const valid = JSON.parse((await stored(page))!) as {
    match: string;
    save: string;
  };
  const save = JSON.parse(valid.save) as Record<string, unknown>;
  const damaged = [
    "not json",
    JSON.stringify({ match: valid.match, save: valid.save.slice(0, 200) }),
    // Readable, but another save format.
    JSON.stringify({
      ...valid,
      save: JSON.stringify({ ...save, format: 999 }),
    }),
  ];
  // The crash halts automatic saving, so the bytes written next stay put.
  await page.evaluate(() => window.__BAC__!.crashNextFrame());
  const dialog = crashDialog(page);
  await expect(dialog).toBeVisible();
  await page.getByRole("button", { name: "Return to main menu" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();

  for (const text of damaged) {
    // No earlier checkpoint, so the new match isn't held by the
    // "Replace recovery checkpoint?" question.
    await storeRecovery(page, null);
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 0);
    // Recovery may claim the session first; damage the bytes after that.
    await page.waitForTimeout(400);
    await storeRecovery(page, text);
    await page.evaluate(() => window.__BAC__!.crashNextFrame());
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      "No usable automatic checkpoint is available for this match.",
    );
    await expect(
      dialog.getByRole("button", { name: "Load last checkpoint" }),
    ).toBeHidden();
    await expect(
      dialog.getByRole("button", { name: "Return to main menu" }),
    ).toBeFocused();
    await expect(
      dialog.getByRole("button", { name: "Download diagnostics" }),
    ).toBeEnabled();
    // Showing the dialog changed nothing in storage.
    expect(await stored(page)).toBe(text);
    await dialog.getByRole("button", { name: "Return to main menu" }).click();
    await expect(page.locator("#start-screen")).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("if loading the offered checkpoint fails, the dialog explains and stays usable (#798 review)", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await startPaused(page);
  await setView(page, { tickBy: 1200, paused: false });
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.evaluate(() => window.__BAC__!.crashNextFrame());
  const dialog = crashDialog(page);
  const recover = dialog.getByRole("button", { name: "Load last checkpoint" });
  await expect(recover).toBeVisible();

  // The entry is damaged after the dialog offered it.
  await storeRecovery(page, "not json");
  await recover.click();
  await expect(dialog).toContainText("Return to the main menu instead.");
  await expect(dialog).toBeVisible();
  await expect(recover).toBeEnabled();
  const menu = dialog.getByRole("button", { name: "Return to main menu" });
  await expect(menu).toBeEnabled();
  await menu.click();
  await expect(page.locator("#start-screen")).toBeVisible();
  expect(errors).toEqual([]);
});
