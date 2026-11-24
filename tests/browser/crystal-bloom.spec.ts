import { expect, test, type Page } from "@playwright/test";

/** Runs `change` against the live session (development builds only). */
async function stage(page: Page, change: string) {
  await page.evaluate(async (change) => {
    const path = "/src/game/session.ts";
    const session = await import(/* @vite-ignore */ path);
    new Function("session", change)(session);
  }, change);
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

test("counts down to a crystal bloom, announces it and draws the new fields", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(page.locator("#bloom-time")).toHaveText(/^0[23]:[0-5]\d$/);

  // Jump close to the first bloom without fighting a three-minute match:
  // remove the armies so the opponent has nothing to attack with.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stage(
    page,
    `const s = session.view.state;
     s.entities = s.entities.filter((e) => e.kind === "headquarters");
     s.tick = 3590;`,
  );
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect(page.locator("#bloom-time")).toHaveText("00:00");
  const fields = (await state(page)).map.deposits.length;
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect
    .poll(async () => (await state(page)).map.deposits.length, {
      timeout: 15000,
    })
    .toBe(fields + 2);
  await expect(page.locator("#message")).toHaveText(
    "Crystal bloom! New fields have grown mid-map.",
  );
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Fit map" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.screenshot({ path: info.outputPath("crystal-bloom.png") });
  const blooms = (await state(page)).map.deposits.filter((d) => d.bloom);
  expect(blooms).toHaveLength(2);
  expect(blooms.every((d) => d.amount === d.capacity)).toBe(true);
  await expect(page.locator("#bloom-time")).toHaveText(/^0[12]:[0-5]\d$/);
  expect(errors).toEqual([]);
});
