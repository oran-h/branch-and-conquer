import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { KEYBOARD_TEST_BUDGET, openGame } from "./keyboard-match";

test("selected Sniper Tower priority is editable and remembered", async ({
  page,
}, info) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  const control = page.locator("#sniper-priority-control");
  const select = page.locator("#sniper-priority");
  await expect(control).toBeHidden();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  const module = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll(String.fromCharCode(92), "/")}`;
  const id = await page.evaluate(async (simulation: string) => {
    const session = "/src/game/session.ts";
    const {
      view,
    }: {
      view: typeof import("../../apps/web/src/game/session").view;
    } = await import(/* @vite-ignore */ session);
    const { spawnEntity }: typeof import("../../packages/simulation/src") =
      await import(/* @vite-ignore */ simulation);
    const hq = view.state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "headquarters",
    )!;
    const tower = spawnEntity(view.state, "sniper-tower", 0, {
      x: hq.x + 3000,
      y: hq.y + 3000,
    });
    view.selected = [tower.id];
    return tower.id;
  }, module);
  await expect(control).toBeVisible();
  await expect(select).toBeInViewport({ ratio: 1 });
  await expect(select).toHaveValue("nearest");
  await select.selectOption("heavy");
  await expect
    .poll(() =>
      page.evaluate(
        (towerId) =>
          window
            .__BAC__!.snapshot()
            .state.entities.find((e) => e.id === towerId)?.sniperTargetPriority,
        id,
      ),
    )
    .toBe("heavy");
  await expect(select).toHaveValue("heavy");
  await page.screenshot({ path: info.outputPath("sniper-priority-heavy.png") });
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(select).toBeDisabled();
  await expect(select).toHaveValue("heavy");
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(select).toBeEnabled();
  await select.selectOption("light");
  await expect
    .poll(() =>
      page.evaluate(
        (towerId) =>
          window
            .__BAC__!.snapshot()
            .state.entities.find((e) => e.id === towerId)?.sniperTargetPriority,
        id,
      ),
    )
    .toBe("light");

  await page.getByRole("button", { name: /Select combat units/ }).click();
  await expect(control).toBeHidden();
  expect(errors).toEqual([]);
});
