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
  await page.getByRole("button", { name: /^Resume/ }).click();
  const at = await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, id);
  await page.mouse.click(at.x, at.y);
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
