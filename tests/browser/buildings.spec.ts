import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

/** Screen position of a tile centre, derived from two known entity positions. */
async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!; // blue headquarters
      const b = s.entities.find((e) => e.id === 3)!; // a blue Sentinel
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(3)!;
      const sx = (pb.x - pa.x) / (b.x - a.x),
        sy = (pb.y - pa.y) / (b.y - a.y);
      return {
        x: pa.x + ((tx! + 0.5) * 1000 - a.x) * sx,
        y: pa.y + ((ty! + 0.5) * 1000 - a.y) * sy,
      };
    },
    [tileX, tileY],
  );
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
});

test("builds a turret from the headquarters with preview, cancel and cooldown", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const build = page.getByRole("button", { name: /Build Turret/ });
  await expect(build).toBeHidden();
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(build).toBeEnabled();

  // Escape and right click both leave placement without spending.
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await build.click();
  const site = await tilePoint(page, 10, 13);
  await page.mouse.click(site.x, site.y, { button: "right" });
  await expect(build).toHaveAttribute("aria-pressed", "false");
  expect((await state(page)).entities.some((e) => e.kind === "turret")).toBe(
    false,
  );

  // An illegal site explains itself and keeps placement open.
  await build.click();
  const far = await tilePoint(page, 15, 13);
  await page.mouse.move(far.x, far.y);
  await expect(page.locator("#message")).toHaveText(
    "Too far from your headquarters.",
  );
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Turret.",
  );
  await mkdir("output/playwright", { recursive: true });
  await page.screenshot({
    path: `output/playwright/turret-preview-${testInfo.project.name}.png`,
  });
  const credits = (await state(page)).players[0].credits;
  await page.mouse.click(site.x, site.y);
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(async () =>
      (await state(page)).entities.filter((e) => e.kind === "turret"),
    )
    .toHaveLength(1);
  const after = await state(page);
  const turret = after.entities.find((e) => e.kind === "turret")!;
  expect(turret.construction).toBeGreaterThan(0);
  expect(after.players[0].credits).toBeLessThanOrEqual(credits - 270 + 40);
  // The cooldown shows on the button and blocks a second placement.
  await expect(build).toBeDisabled();
  await expect(page.locator("#build-turret-cost")).toHaveText(/^\d+ s$/);

  // Selecting the site offers a refund while it is under construction.
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    turret.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#selection-title")).toHaveText("Turret");
  await expect(page.locator("#selection-description")).toContainText(
    "Under construction",
  );
  await page.screenshot({
    path: `output/playwright/turret-construction-${testInfo.project.name}.png`,
  });
  const cancel = page.getByRole("button", { name: /Cancel construction/ });
  await expect(cancel).toBeVisible();
  await cancel.click();
  await expect
    .poll(async () =>
      (await state(page)).entities.some((e) => e.kind === "turret"),
    )
    .toBe(false);
  expect(errors).toEqual([]);
});

test("the rally flag's tile is refused with a reason, and a click there builds nothing", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const build = page.getByRole("button", { name: /Build Turret/ });
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");

  // Blue's flag starts on tile (9, 14); recruits are sent there.
  const rally = (await state(page)).entities.find((e) => e.id === 1)!.rally;
  expect([Math.floor(rally.x / 1000), Math.floor(rally.y / 1000)]).toEqual([
    9, 14,
  ]);
  const flag = await tilePoint(page, 9, 14);
  await page.mouse.move(flag.x, flag.y);
  await expect(page.locator("#message")).toHaveText(
    "Move the rally point before building here.",
  );
  const before = await state(page);
  await page.mouse.click(flag.x, flag.y);
  // The refused click keeps placement open and spends nothing.
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#message")).toHaveText(
    "Move the rally point before building here.",
  );
  const after = await state(page);
  expect(after.entities.some((e) => e.kind === "turret")).toBe(false);
  expect(after.players[0].credits).toBeGreaterThanOrEqual(
    before.players[0].credits,
  );
  expect(after.players[0].nextBuildTick).toBe(0);

  // A legal tile nearby still reads as buildable.
  const site = await tilePoint(page, 10, 13);
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Turret.",
  );
  await page.keyboard.press("Escape");
  await expect(build).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

test("Build and Airstrike targeting cancel each other; the last choice decides the click", async ({
  page,
}) => {
  const build = page.getByRole("button", { name: /Build Turret/ });
  const airstrike = page.getByRole("button", { name: /Airstrike/ });
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const site = await tilePoint(page, 10, 13);
  const spent = async () => {
    const s = await state(page);
    return 360 + s.players[0].gathered - s.players[0].credits;
  };

  // Build → Airstrike: only Airstrike stays armed, and the click buys a flight.
  await build.click();
  await airstrike.click();
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await expect(airstrike).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(site.x, site.y);
  await expect.poll(spent).toBe(150);
  const s = await state(page);
  expect(s.entities.some((e) => e.kind === "turret")).toBe(false);
  expect(
    s.airstrikes.length +
      s.commands.filter((c) => c.type === "airstrike").length,
  ).toBe(1);
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  await expect(build).toHaveAttribute("aria-pressed", "false");
});

test("Attack move after Build issues the attack move instead of buying a turret", async ({
  page,
}) => {
  const build = page.getByRole("button", { name: /Build Turret/ });
  const attackMove = page.getByRole("button", { name: /Attack move/ });
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  const site = await tilePoint(page, 10, 13);
  await page.mouse.click(hq.x, hq.y);
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await attackMove.click();
  await expect(attackMove).toHaveClass(/active/);
  await expect(page.locator("#message")).toHaveText(
    "Attack move: click a destination on the battlefield.",
  );
  const before = await state(page);
  const army = before.entities
    .filter((e) => e.owner === 0 && e.kind === "soldier")
    .map((e) => e.id);
  expect(army).toHaveLength(3);
  await page.mouse.click(site.x, site.y);
  await expect
    .poll(async () =>
      (await state(page)).entities
        .filter((e) => army.includes(e.id))
        .map((e) => e.order.type),
    )
    .toEqual(["attack-move", "attack-move", "attack-move"]);
  const after = await state(page);
  expect(after.entities.some((e) => e.kind === "turret")).toBe(false);
  expect(after.players[0].credits - after.players[0].gathered).toBe(
    before.players[0].credits - before.players[0].gathered,
  );
  await expect(attackMove).not.toHaveClass(/active/);
});
