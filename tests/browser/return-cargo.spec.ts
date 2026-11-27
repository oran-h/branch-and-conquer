import { expect, test } from "@playwright/test";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";

test("banks a partial load through the player action and resumes the route", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const snapshot = () => page.evaluate(() => window.__BAC__!.snapshot());
  const worker = (await snapshot()).state.entities.find(
    (e) => e.owner === 0 && e.kind === "harvester",
  )!;
  await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(
      /* @vite-ignore */ session
    )) as typeof import("../../apps/web/src/game/session");
    const unit = view.state.entities.find((entity) => entity.id === id)!;
    unit.order = { type: "idle" };
    unit.cargo = 0;
  }, worker.id);
  const at = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    worker.id,
  );
  await page.mouse.click(at.x, at.y);
  await expect
    .poll(async () => (await snapshot()).selected)
    .toEqual([worker.id]);
  const action = page.locator("#return-cargo");
  await expect(action).toBeDisabled();
  await expect(action).toContainText("Harvester is empty.");

  // Stage one load away from headquarters; the action and 35-credit delivery
  // still use normal browser input and simulation ticks.
  const staged = await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(
      /* @vite-ignore */ session
    )) as typeof import("../../apps/web/src/game/session");
    const unit = view.state.entities.find((entity) => entity.id === id)!;
    const deposit = view.state.map.deposits[0]!;
    unit.x = deposit.x + 4000;
    unit.y = deposit.y;
    unit.cargo = 35;
    unit.harvestProgress = 0;
    unit.movement!.path = [];
    unit.movement!.pathGoal = "";
    unit.order = { type: "harvest", depositId: deposit.id };
    return { credits: view.state.players[0].credits, depositId: deposit.id };
  }, worker.id);
  await expect(action).toContainText("35 crystals");
  await action.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#selection-description")).toContainText(
    "Returning to headquarters",
  );
  await expect(action).toBeDisabled();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const delivered = await page.evaluate((id) => {
    const game = window.__BAC__!;
    for (let i = 0; i < 600; i++) {
      const { state } = game.snapshot();
      const unit = state.entities.find((e) => e.id === id)!;
      if (unit.order.type !== "return-cargo") {
        return {
          order: unit.order,
          cargo: unit.cargo,
          credits: state.players[0].credits,
        };
      }
      game.advance(1);
    }
    throw new Error("The Harvester did not unload within 600 ticks");
  }, worker.id);
  expect(delivered).toEqual({
    order: { type: "harvest", depositId: staged.depositId },
    cargo: 0,
    credits: staged.credits + 35,
  });
  await expect(page.locator("#credits")).toHaveText(
    String(staged.credits + 35),
  );
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const renderer = "/src/game/create-renderer.ts";
        const { battle }: { battle: BattleScene } = await import(
          /* @vite-ignore */ renderer
        );
        return battle.children.list.flatMap((child) =>
          child.type === "Text" &&
          "text" in child &&
          typeof child.text === "string" &&
          /^\+\d+$/.test(child.text)
            ? [child.text]
            : [],
        );
      }),
    )
    .toEqual(["+35"]);
  await page.screenshot({ path: test.info().outputPath("returned-cargo.png") });
});
