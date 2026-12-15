import { expect, test } from "@playwright/test";
import { openMoreOrders } from "./menu-helpers";

test("right-drag cancels Ambush instead of starting line deployment, while short right-click and E+Shift right-drag work (#576)", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Select starting Sentinels via Select combat units (G)
  await page.keyboard.press("g");
  await expect
    .poll(
      async () =>
        (await page.evaluate(() => window.__BAC__!.snapshot().selected)).length,
    )
    .toBeGreaterThanOrEqual(2);

  const pos = await page.evaluate(() => {
    const { state, selected } = window.__BAC__!.snapshot();
    const first = state.entities.find((e) => e.id === selected[0])!;
    return window.__BAC__!.screenPoint(first.id)!;
  });

  // 1. Arm Ambush, then right-drag past 18px: Ambush cancels and no move command is issued.
  const ambushBtn = page.locator("#set-ambush");
  await ambushBtn.click();
  await expect(ambushBtn).toHaveAttribute("aria-pressed", "true");
  const beforeCmds = await page.evaluate(
    () => window.__BAC__!.snapshot().state.commands.length,
  );
  const beforePositions = await page.evaluate(() => {
    const { state, selected } = window.__BAC__!.snapshot();
    return state.entities
      .filter((e) => selected.includes(e.id))
      .map(({ id, x, y }) => ({ id, x, y }));
  });
  await page.mouse.move(pos.x + 60, pos.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(pos.x + 150, pos.y, { steps: 6 });
  await page.mouse.up({ button: "right" });

  await expect(ambushBtn).toHaveAttribute("aria-pressed", "false");
  const afterAmbushCancel = await page.evaluate(() => {
    const { state, selected } = window.__BAC__!.snapshot();
    return {
      commands: state.commands.length,
      orders: selected.map(
        (id) => state.entities.find((e) => e.id === id)!.order.type,
      ),
    };
  });
  expect(afterAmbushCancel.commands).toBe(beforeCmds);
  expect(afterAmbushCancel.orders.every((o) => o === "idle")).toBe(true);
  expect(
    await page.evaluate(() => {
      const { state, selected } = window.__BAC__!.snapshot();
      return state.entities
        .filter((e) => selected.includes(e.id))
        .map(({ id, x, y }) => ({ id, x, y }));
    }),
  ).toEqual(beforePositions);

  // 2. Ordinary short right-click moves Sentinels normally.
  await page.mouse.click(pos.x + 50, pos.y + 30, { button: "right" });
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const { state, selected } = window.__BAC__!.snapshot();
        return state.entities.find((e) => e.id === selected[0])!.order.type;
      }),
    )
    .toBe("move");

  // 3. E (Attack move) + Shift + right-drag past 18px queues an attack-move line.
  await page.keyboard.press("e");
  await page.keyboard.down("Shift");
  await page.mouse.move(pos.x + 70, pos.y - 40);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(pos.x + 180, pos.y - 40, { steps: 6 });
  await page.mouse.up({ button: "right" });
  await page.keyboard.up("Shift");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const { state, selected } = window.__BAC__!.snapshot();
        return (
          state.entities.find((e) => e.id === selected[0])!.waypoints?.length ??
          0
        );
      }),
    )
    .toBeGreaterThanOrEqual(1);

  // The visible alternative commits only after the second native click.
  await openMoreOrders(page);
  const deploy = page.locator("#deploy-line");
  await deploy.click();
  await expect(deploy).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(pos.x + 70, pos.y + 60);
  await page.mouse.move(pos.x + 180, pos.y + 60);
  await expect(deploy).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({
    path: info.outputPath("two-click-line-preview.png"),
  });
  await page.mouse.click(pos.x + 180, pos.y + 60);
  await expect(deploy).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { state, selected } = window.__BAC__!.snapshot();
        return state.entities
          .filter((e) => selected.includes(e.id))
          .every((e) => e.order.type === "move");
      }),
    )
    .toBe(true);
  await page.screenshot({
    path: info.outputPath("two-click-line-committed.png"),
  });
});
