import { expect, test } from "@playwright/test";

test("produces one Field Commander and rallies nearby troops", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.players[0].credits = 2000;
  });
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await page.locator("#produce-commander").click();
  await expect(page.locator("#produce-commander")).toBeDisabled();

  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(320));
  const id = (
    await page.evaluate(() => window.__BAC__!.snapshot().state)
  ).entities.find((e) => e.kind === "commander" && e.owner === 0)!.id;
  // Walk it a little east of the rally flag, clear of the headquarters
  // sprite and the starting Sentinels, but still within Rally Cry's reach
  // of them, so a click selects the Commander alone.
  await page.evaluate(async (id) => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    const commander = view.state.entities.find(
      (e: { id: number }) => e.id === id,
    );
    commander.x += 2500;
    commander.order = { type: "idle" };
  }, id);
  await page.evaluate(() => window.__BAC__!.advance(1));
  await page.getByRole("button", { name: /^Resume/ }).click();
  const at = await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, id);
  // The first click can land before the resumed game handles input, so
  // click until the Commander is the selection.
  await expect(async () => {
    await page.mouse.click(at.x, at.y);
    await expect(page.locator("#selection-title")).toHaveText(
      /Field Commander/,
      { timeout: 500 },
    );
  }).toPass({ timeout: 10000 });
  const button = page.getByRole("button", { name: /Rally Cry/ });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(button).toBeDisabled();
  await expect
    .poll(
      async () =>
        (
          await page.evaluate(() => window.__BAC__!.snapshot().state)
        ).entities.filter((e) => e.owner === 0 && (e.rallyUntilTick ?? 0) > 0)
          .length,
    )
    .toBeGreaterThan(1);
  expect(errors).toEqual([]);
});
