import { expect, test } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";
import {
  KEYBOARD_TEST_BUDGET,
  acceptedCommands,
  focusBody,
  openGame,
} from "./keyboard-match";

test("T and C produce one unit per press only with the HQ selected", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await expect(page.locator("#produce-tank kbd")).toHaveText("T");
  await expect(page.locator("#produce-harvester kbd")).toHaveText("C");

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await focusBody(page);

  // Without the HQ selection, neither shortcut is allowed to spend credits.
  const commandsBefore = await acceptedCommands(page);
  await page.keyboard.press("KeyT");
  await page.keyboard.press("KeyC");
  expect(await acceptedCommands(page)).toEqual(commandsBefore);

  const hqId = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find(
          (entity) => entity.owner === 0 && entity.kind === "headquarters",
        )!.id,
  );
  await page.getByRole("button", { name: /Headquarters/ }).click();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([hqId]);

  // Fund both commands and keep the assertions independent from crystal income.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.players[0].credits = 2000;
  });
  const before = await page.evaluate(() => {
    const player = window.__BAC__!.snapshot().state.players[0]!;
    return player.credits - player.gathered;
  });
  await focusBody(page);
  const prior = await acceptedCommands(page);
  await page.keyboard.press("KeyT");
  await page.keyboard.press("KeyC");
  await expect
    .poll(async () => (await acceptedCommands(page)).slice(prior.length))
    .toEqual(["produce", "produce"]);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const player = window.__BAC__!.snapshot().state.players[0]!;
        return player.credits - player.gathered;
      }),
    )
    .toBe(before - DEFINITIONS.tank.cost - DEFINITIONS.harvester.cost);

  // Held-key auto-repeats must never issue additional produce commands.
  await page.keyboard.down("KeyC");
  await page.keyboard.down("KeyC");
  await page.keyboard.down("KeyC");
  await page.keyboard.up("KeyC");
  await expect
    .poll(async () => (await acceptedCommands(page)).slice(prior.length))
    .toEqual(["produce", "produce", "produce"]);
  await expect(page.locator("#produce-tank kbd")).toHaveText("T");
  await expect(page.locator("#produce-harvester kbd")).toHaveText("C");
  expect(errors).toEqual([]);
});
