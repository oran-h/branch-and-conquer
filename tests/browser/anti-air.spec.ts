import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { altitudeOf } from "../../apps/web/src/art/presentation";
import type { view as View } from "../../apps/web/src/game/session";
import type {
  revealVision as RevealVision,
  spawnEntity as SpawnEntity,
} from "../../packages/simulation/src";

test("shows Flak Truck in Vehicles & Siege, labels Almanac Targets accurately, and explains target-layer refusals", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));

  // 1. Almanac: Flak Truck reads "Air only", Sentinel/Tank/Medic read "Ground only", Turret reads "Ground and air".
  await page.locator("#menu-tools-toggle").click();
  await page.locator("#menu-almanac").click();
  const almanac = page.locator("#almanac-dialog");
  await expect(almanac).toBeVisible();
  const cardText = (kind: string) =>
    almanac.locator(`.almanac-card[data-kind="${kind}"]`);
  await expect(cardText("flak-truck")).toContainText("Air only");
  await expect(cardText("soldier")).toContainText("Ground only");
  await expect(cardText("tank")).toContainText("Ground only");
  await expect(cardText("medic")).toContainText("Ground only");
  await expect(cardText("turret")).toContainText("Ground and air");
  await almanac.getByRole("button", { name: "Close almanac" }).click();
  await expect(almanac).toBeHidden();

  // 2. Field manual lists Flak Truck.
  await page.locator("#menu-help-toggle").click();
  await page.locator("#menu-help").click();
  const manual = page.locator("#help-dialog");
  await expect(manual).toBeVisible();
  await expect(manual).toContainText("Flak Truck");
  await manual.getByRole("button", { name: "Close field manual" }).click();
  await expect(manual).toBeHidden();

  // 3. Production panel: Flak Truck sits under Vehicles & Siege with clear air-only description and queues legally.
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page
    .locator(
      '.production-group[data-group="vehicles"] .production-group-toggle',
    )
    .click();
  const flakButton = page.locator("#produce-flak-truck");
  await expect(flakButton).toBeVisible();
  await expect(flakButton).toContainText("Flak Truck");
  await flakButton.hover();
  await expect(page.locator("#production-detail")).toContainText("Flak Truck");
  await expect(page.locator("#production-detail")).toContainText(
    "targets air only",
  );
  await flakButton.click();
  await expect(page.locator("#queue")).toContainText("Flak Truck");

  // 4. Live target-layer refusal feedback in the battlefield UI.
  await page.getByRole("button", { name: /^Pause/ }).click();
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  const ids = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const {
      spawnEntity,
      revealVision,
    }: { spawnEntity: typeof SpawnEntity; revealVision: typeof RevealVision } =
      await import(/* @vite-ignore */ path);
    const flak = spawnEntity(view.state, "flak-truck", 0, {
      x: 11500,
      y: 34500,
    });
    const enemyTank = spawnEntity(view.state, "tank", 1, {
      x: 14500,
      y: 34500,
    });
    enemyTank.weapon!.nextAttack = 1_000_000;
    const enemyPlane = spawnEntity(view.state, "aircraft", 1, {
      x: 14500,
      y: 37500,
    });
    enemyPlane.weapon!.nextAttack = 1_000_000;
    revealVision(view.state);
    const sentinel = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    return {
      flak: flak.id,
      sentinel: sentinel.id,
      enemyTank: enemyTank.id,
      enemyPlane: enemyPlane.id,
    };
  }, simulation);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Select Flak Truck and right-click an enemy ground Tank -> air-only refusal.
  const flakPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ids.flak,
  );
  const tankPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ids.enemyTank,
  );
  await page.mouse.click(flakPoint.x, flakPoint.y);
  await expect(page.locator("#selection-title")).toHaveText("Flak Truck");
  await page.mouse.click(tankPoint.x, tankPoint.y, { button: "right" });
  await expect(page.locator("#message")).toHaveText(
    "Selected units can only attack air targets.",
  );

  // Select ground-only Sentinel and right-click enemy Aircraft body -> cannot-attack-air refusal.
  const sentinelPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ids.sentinel,
  );
  const planeBody = await page.evaluate(
    ({ id, alt }) => {
      const game = window.__BAC__!;
      const p = game.screenPoint(id)!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === 3)!;
      const pa = game.screenPoint(1)!;
      const pb = game.screenPoint(3)!;
      const zoom = ((pb.x - pa.x) / (b.x - a.x)) * (1000 / 48);
      return { x: p.x, y: p.y - alt * zoom };
    },
    { id: ids.enemyPlane, alt: altitudeOf("aircraft") },
  );
  await page.mouse.click(sentinelPoint.x, sentinelPoint.y);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");
  await page.mouse.click(planeBody.x, planeBody.y, { button: "right" });
  await expect(page.locator("#message")).toHaveText(
    "Selected units cannot attack air targets.",
  );

  expect(errors).toEqual([]);
});
