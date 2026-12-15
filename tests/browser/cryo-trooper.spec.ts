import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { openMoreOrders } from "./menu-helpers";
import { clickCanvasAt } from "./canvas-input";
import { KEYBOARD_TEST_BUDGET, startMatch, viewFlags } from "./keyboard-match";

test("only the last chosen targeting action handles a click", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\\\", "/")}`;
  const ids = await page.evaluate(async (simulation) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(
      /* @vite-ignore */ session
    )) as typeof import("../../apps/web/src/game/session");
    const { spawnEntity } = (await import(
      /* @vite-ignore */ simulation
    )) as typeof import("../../packages/simulation/src");
    const anchor = view.state.entities.find(
      (unit) => unit.id === view.selected[0],
    )!;
    const cryo = spawnEntity(view.state, "cryo-trooper", 0, {
      x: anchor.x,
      y: anchor.y + 1500,
    });
    const target = spawnEntity(view.state, "troop-transport", 1, {
      x: cryo.x + 1250,
      y: cryo.y,
    });
    // Keep the target alive through the longer Attack move step.
    target.maxHealth *= 20;
    target.health = target.maxHealth;
    view.selected = [cryo.id];
    return { cryo: cryo.id, target: target.id };
  }, simulation);
  const freeze = page.locator("#freeze-shot");
  const status = page.locator("#message");
  const shotSpent = () =>
    page.evaluate((id) => {
      const { state } = window.__BAC__!.snapshot();
      return (
        (state.entities.find((unit) => unit.id === id)?.weapon?.nextAttack ??
          0) > state.tick
      );
    }, ids.cryo);
  const target = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ids.target,
  );
  const source = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ids.cryo,
  );
  const ground = { x: (source.x + target.x) / 2, y: target.y + 18 };
  // Commands apply on the next tick, so wait before checking nothing moved.
  const settledOrder = async () => {
    await page.waitForTimeout(600);
    return cryoOrder();
  };
  const cryoOrder = () =>
    page.evaluate(
      (id) =>
        window.__BAC__!.snapshot().state.entities.find((unit) => unit.id === id)
          ?.order.type,
      ids.cryo,
    );

  await openMoreOrders(page);
  await freeze.click();
  await page.keyboard.press("Escape");
  await expect(freeze).toHaveAttribute("aria-pressed", "false");
  await expect(status).toHaveText("Freeze Shot cancelled.");

  await freeze.click();
  await page.mouse.click(ground.x, ground.y, { button: "right" });
  await expect(freeze).toHaveAttribute("aria-pressed", "false");
  expect(await shotSpent()).toBe(false);
  expect(await settledOrder()).toBe("idle");

  // Deploy Line shares the targeting registry in both directions.
  const deployLine = page.locator("#deploy-line");
  await freeze.click();
  await page.keyboard.press("KeyL");
  await expect(freeze).toHaveAttribute("aria-pressed", "false");
  await expect(deployLine).toHaveAttribute("aria-pressed", "true");
  await freeze.click();
  await expect(deployLine).toHaveAttribute("aria-pressed", "false");
  await expect(freeze).toHaveAttribute("aria-pressed", "true");

  // A right-drag while aiming cancels the shot instead of deploying a line.
  await page.mouse.move(ground.x, ground.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(ground.x + 90, ground.y, { steps: 6 });
  await page.mouse.up({ button: "right" });
  await expect(freeze).toHaveAttribute("aria-pressed", "false");
  expect(await settledOrder()).toBe("idle");
  expect(await shotSpent()).toBe(false);

  await freeze.click();
  await page.keyboard.press("KeyE");
  await expect(freeze).toHaveAttribute("aria-pressed", "false");
  await expect(status).toContainText("Attack move");
  await clickCanvasAt(page, ground);
  await expect.poll(cryoOrder).toBe("attack-move");
  expect(await shotSpent()).toBe(false);

  await page.keyboard.press("KeyE");
  await expect(status).toContainText("Attack move");
  await freeze.click();
  await expect(freeze).toHaveAttribute("aria-pressed", "true");
  expect((await viewFlags(page)).attackMode).toBe(false);
  await clickCanvasAt(page, target);
  await expect.poll(shotSpent).toBe(true);
  await expect(freeze).toHaveAttribute("aria-pressed", "false");
  expect((await viewFlags(page)).attackMode).toBe(false);
  expect(errors).toEqual([]);
});
