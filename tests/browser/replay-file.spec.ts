import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { closeAdvancedSetup, openAdvancedSetup } from "./menu-helpers";

// A jump re-runs the match from its start a few milliseconds a frame.
const SEEK = { timeout: 90_000 };

const replayTick = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state.tick);
const storedRecords = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      Object.keys(localStorage)
        .filter(
          (key) =>
            key.startsWith("bac-records") ||
            key.startsWith("bac-saved-game") ||
            key === "bac-recovery",
        )
        .map((key) => [key, localStorage.getItem(key)]),
    ),
  );

/** Plays a real match to its end, as `replay.spec.ts` does. */
async function finishedMatch(page: Page): Promise<number> {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await openAdvancedSetup(page);
  await page
    .getByRole("group", { name: "Fog of war" })
    .getByRole("button", { name: "Live sight" })
    .click();
  await closeAdvancedSetup(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#home").click();
  await page.locator("#produce-soldier").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  for (let i = 0; i < 4; i++) {
    const end = await page.evaluate(() => window.__BAC__!.advance(12000));
    if (end.outcome !== "playing") break;
  }
  await expect(page.locator("#result-screen")).toBeVisible();
  return replayTick(page);
}

test("a finished Live Sight match downloads as a replay file that opens after a reload", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const end = await finishedMatch(page);

  // The result card offers the download next to Watch replay.
  const download = page.getByRole("button", { name: "Download replay" });
  await expect(download).toBeVisible();
  await page.screenshot({
    path: info.outputPath("result-card-download-replay.png"),
  });
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    download.click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/\.bacreplay$/);
  const path = info.outputPath("match.bacreplay");
  await file.saveAs(path);
  expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({
    kind: "branch-and-conquer-replay",
    record: { liveSight: true },
  });

  // A fresh page has no recording in memory; the file is the only source.
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__);
  // Compose #742 with file playback: a valid recovery checkpoint must stay
  // visible on the menu and unchanged throughout an imported replay.
  const seeded = await page.evaluate(async () => {
    const sessionPath = "/src/game/session.ts";
    const savePath = "/src/saved-game.ts";
    const { view } = await import(/* @vite-ignore */ sessionPath);
    const { saveGame } = await import(/* @vite-ignore */ savePath);
    return saveGame(view.state, {
      getItem: () => null,
      removeItem: () => {},
      setItem: (_key: string, save: string) =>
        localStorage.setItem(
          "bac-recovery",
          JSON.stringify({ match: "replay-isolation-fixture", save }),
        ),
    });
  });
  expect(seeded).toBe(true);
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__);
  await expect(page.locator("#recover-match")).toBeEnabled();
  await page.locator("#menu-tools-toggle").click();
  await expect(page.locator("#menu-tools-menu")).toBeVisible();
  const openButton = page.locator("#open-replay-file");
  await expect(openButton).toBeEnabled();
  await page.screenshot({
    path: info.outputPath("main-menu-open-replay.png"),
  });
  const before = await storedRecords(page);

  // A file that is not a replay is refused and the menu stays as it was.
  await page.locator("#replay-file-input").setInputFiles({
    name: "notes.bacreplay",
    mimeType: "application/json",
    buffer: Buffer.from('{"hello":"world"}'),
  });
  await expect(page.locator("#replay-file-note")).toHaveText(
    "This replay file is damaged or not a replay.",
  );
  await expect(page.locator("#start-screen")).toBeVisible();

  // The real file opens the viewer over the menu, with orders disabled.
  await page.locator("#replay-file-input").setInputFiles(path);
  await expect(page.locator("#start-screen")).toBeHidden();
  await expect(page.locator("#replay-bar")).toBeVisible();
  await expect(page.locator("#replay-toggle")).toBeFocused();
  await expect(page.locator(".sidebar")).toHaveJSProperty("inert", true);
  await expect(page.locator("#replay-close")).toHaveText("Main menu");
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.liveSight),
  ).toBe(true);
  await expect(page.locator("#replay-status")).toHaveText(
    "Unverified until it reaches the end of the match.",
  );
  await expect(page.locator("#replace-recovery-dialog")).not.toBeVisible();
  await expect(page.locator("#enable-recovery")).toBeHidden();
  await page.screenshot({
    path: info.outputPath("replay-from-file.png"),
  });

  // Imported recordings use the same skip controls and preserve pause/speed.
  const toggle = page.locator("#replay-toggle");
  await toggle.click();
  await expect(toggle).toContainText("Play");
  await expect(toggle).toHaveAttribute("aria-keyshortcuts", "Space");
  await page.locator("#replay-seek").fill("0");
  await expect.poll(() => replayTick(page), SEEK).toBe(0);
  await page.locator('[data-replay-speed="2"]').click();
  await toggle.focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#replay-back")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#replay-forward")).toBeFocused();
  await page.keyboard.press("Space");
  await expect.poll(() => replayTick(page), SEEK).toBe(200);
  await expect(toggle).toContainText("Play");
  await page.locator("#replay-forward").click({ clickCount: 3 });
  await expect.poll(() => replayTick(page), SEEK).toBe(800);
  await page.locator("#replay-back").click();
  await expect.poll(() => replayTick(page), SEEK).toBe(600);
  await expect(page.locator('[data-replay-speed="2"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({ path: info.outputPath("imported-replay-skips.png") });

  // Played to the end, it matches the recorded match exactly.
  await page.locator("#replay-seek").fill(String(end));
  await expect.poll(() => replayTick(page), SEEK).toBe(end);
  await expect(page.locator("#replay-status")).toHaveText(
    "End of the match. This replay matches the recorded match.",
  );
  // Watching it counted nothing and saved nothing, and showed no result card.
  await expect(page.locator("#result-screen")).toBeHidden();

  // Closing returns to the main menu, not to a result card.
  await page.locator("#replay-close").click();
  await expect(page.locator("#start-screen")).toBeVisible();
  await expect(page.locator("#replay-bar")).toBeHidden();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(openButton).toBeFocused();
  await expect(page.locator("#recover-match")).toBeVisible();
  expect(await storedRecords(page)).toEqual(before);
  expect(errors).toEqual([]);
});
