import { expect, test } from "@playwright/test";
import { restartFromPause } from "./match-controls";

test("finds a stopped Harvester and sends it back to a crystal deposit", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.goto("/");
  const idle = page.locator("#idle-harvesters");
  await expect(idle).toBeHidden();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(idle).toHaveText("Idle Harvesters 0");
  await expect(idle).toBeDisabled();

  const snapshot = () => page.evaluate(() => window.__BAC__!.snapshot());
  const worker = (await snapshot()).state.entities.find(
    (unit) => unit.owner === 0 && unit.kind === "harvester",
  )!;
  const workerPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    worker.id,
  );
  await page.mouse.click(workerPoint.x, workerPoint.y);
  await expect
    .poll(async () => (await snapshot()).selected)
    .toEqual([worker.id]);
  await page.keyboard.press("x");
  await expect(idle).toHaveText("Idle Harvesters 1");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await snapshot()).selected).toEqual([]);
  await idle.focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await snapshot()).selected)
    .toEqual([worker.id]);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.screenshot({ path: test.info().outputPath("idle-harvester.png") });

  const deposit = await page.evaluate(() => {
    const game = window.__BAC__!;
    const { state } = game.snapshot();
    const [home, enemy] = state.entities.filter(
      (unit) => unit.kind === "headquarters",
    );
    const crystal = state.map.deposits[0]!;
    const a = game.screenPoint(home!.id)!;
    const b = game.screenPoint(enemy!.id)!;
    const scale = (b.x - a.x) / (enemy!.x - home!.x);
    return {
      x: a.x + (crystal.x - home!.x) * scale,
      y: a.y + (crystal.y - home!.y) * scale,
      id: crystal.id,
    };
  });
  await page.mouse.click(deposit.x, deposit.y, { button: "right" });
  await expect
    .poll(
      async () =>
        (await snapshot()).state.entities.find((unit) => unit.id === worker.id)
          ?.order,
    )
    .toEqual({ type: "harvest", depositId: deposit.id });
  await expect(idle).toHaveText("Idle Harvesters 0");

  await page.keyboard.press("x");
  await expect(idle).toHaveText("Idle Harvesters 1");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(idle).toBeDisabled();
  await restartFromPause(page);
  await expect(idle).toHaveText("Idle Harvesters 0");
  await expect(idle).toBeDisabled();
});
