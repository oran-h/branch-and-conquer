import { expect, test, type Page } from "@playwright/test";
import {
  DEFINITIONS,
  SURVIVAL_WAVES,
  TERRITORY,
} from "../../packages/content/src";
import { TICKS_PER_SECOND } from "../../packages/shared/src";

type Point = { x: number; y: number };

const SITE = { x: 32500, y: 23500 };
const DEPOSIT = { x: 32500, y: 24500 };
// Two tiles north of the deposit, beyond the right-click harvesting radius.
const SCOUT_POINT = { x: 32500, y: 22500 };
const CENTRAL_DEPOSIT_ID = 3;

async function screenPoint(page: Page, world: Point): Promise<Point> {
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  return page.evaluate((world) => {
    const game = window.__BAC__!;
    const [blue, red] = game
      .snapshot()
      .state.entities.filter((entity) => entity.kind === "headquarters");
    const a = game.screenPoint(blue!.id)!;
    const b = game.screenPoint(red!.id)!;
    const scale = (b.x - a.x) / (red!.x - blue!.x);
    return {
      x: a.x + (world.x - blue!.x) * scale,
      y: a.y + (world.y - blue!.y) * scale,
    };
  }, world);
}

test("explores, builds and delivers mixed standard+rich credits (145) to a central Refinery", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?seed=2026");
  await page
    .getByRole("combobox", { name: "Battlefield", exact: true })
    .selectOption("verdant-divide");
  // Survival provides a scheduled opening before the first raid. It uses
  // normal placement, movement, harvesting and combat rules.
  await page.getByRole("button", { name: /^Survival/ }).click();
  await expect(page.locator("#survival-hud")).toBeVisible();
  const workerId = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find(
          (entity) => entity.kind === "harvester" && entity.owner === 0,
        )!.id,
  );
  const selectWorker = async () => {
    await page.waitForFunction(() => window.__BAC__?.viewDrawn());
    const worker = await page.evaluate(
      (id) => window.__BAC__!.screenPoint(id),
      workerId,
    );
    expect(worker, "the scouting Harvester must still be alive").not.toBeNull();
    await page.mouse.click(worker!.x, worker!.y);
    await expect(page.locator("#selection-title")).toHaveText("Harvester");
  };
  const capture = (name: string) =>
    page.screenshot({ path: testInfo.outputPath(`refinery-${name}.png`) });

  await page.getByRole("button", { name: "Fit map" }).click();
  const home = await screenPoint(page, { x: 8500, y: 37500 });
  const site = await screenPoint(page, SITE);
  const deposit = await screenPoint(page, DEPOSIT);
  const build = page.getByRole("button", { name: /Build Refinery/ });
  const message = page.locator("#message");

  await page.mouse.click(home.x, home.y);
  await build.click();
  await page.mouse.move(site.x, site.y);
  await expect(message).toHaveText(
    "Explore the ground around that site first.",
  );
  await page.mouse.click(site.x, site.y);
  await expect(message).toHaveText(
    "Explore the ground around that site first.",
  );
  await expect(build).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(() =>
      window
        .__BAC__!.snapshot()
        .state.entities.some((e) => e.kind === "refinery"),
    ),
  ).toBe(false);
  await capture("unexplored");
  await page.mouse.click(site.x, site.y, { button: "right" });

  await selectWorker();
  const scoutPoint = await screenPoint(page, SCOUT_POINT);
  await page.mouse.click(scoutPoint.x, scoutPoint.y, { button: "right" });
  // Territory (#365): workers explore but do not capture. Send an escort
  // through the same native command boundary to connect the outpost site.
  const escort = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(escort.x, escort.y);
  const escortPoint = await screenPoint(page, { x: 30500, y: 23500 });
  await page.mouse.click(escortPoint.x, escortPoint.y, { button: "right" });
  // Drive the actual ticks between native inputs so frame rate cannot turn
  // scouting or construction into a wall-clock timeout on slow runners.
  const scout = await page.evaluate(
    ({ workerId, target, limit }) => {
      const game = window.__BAC__!;
      for (let elapsed = 0; elapsed < limit; elapsed += 10) {
        if (game.advance(10).advanced < 10) break;
        const { state } = game.snapshot();
        const worker = state.entities.find((entity) => entity.id === workerId);
        if (!worker) break;
        if (Math.hypot(worker.x - target.x, worker.y - target.y) < 500)
          return { arrived: true, tick: state.tick };
      }
      const { state } = game.snapshot();
      return {
        arrived: false,
        tick: state.tick,
        worker: state.entities.find((entity) => entity.id === workerId),
        credits: state.players[0].credits,
      };
    },
    { workerId, target: SCOUT_POINT, limit: 32 * TICKS_PER_SECOND },
  );
  expect(scout).toMatchObject({ arrived: true });
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    2 * TERRITORY.updateIntervalTicks,
  );

  await page.mouse.click(home.x, home.y);
  await build.click();
  await page.mouse.move(site.x, site.y);
  await expect(message).toHaveText("Left click to build the Refinery.");
  await capture("placement");
  await page.mouse.click(site.x, site.y);
  await expect(build).toHaveAttribute("aria-pressed", "false");

  const refineryState = () =>
    page.evaluate(() =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.kind === "refinery"),
    );
  await page.evaluate(() => window.__BAC__!.advance(1));
  const refinery = await refineryState();
  expect(refinery).toMatchObject({ ...SITE, owner: 0 });
  expect(refinery!.construction).toBeGreaterThan(0);
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    DEFINITIONS.refinery.buildTicks,
  );
  expect(await refineryState()).toMatchObject({
    id: refinery!.id,
    construction: 0,
  });

  await page.mouse.click(site.x, site.y);
  await expect(page.locator("#selection-title")).toHaveText("Refinery");
  await expect(page.locator("#selection-description")).toHaveText(
    "Active · accepts crystal deliveries",
  );
  await expect(
    page.getByRole("button", { name: /Sell Refinery/ }),
  ).toBeEnabled();
  await capture("active");

  await selectWorker();
  await page.mouse.click(deposit.x, deposit.y, { button: "right" });
  const delivery = await page.evaluate(
    ({ workerId, refineryId, depositId, waveTick }) => {
      const game = window.__BAC__!;
      game.advance(1);
      let { state } = game.snapshot();
      const assignedOrder = state.entities.find(
        (e) => e.id === workerId,
      )?.order;
      while (state.tick < waveTick) {
        const before = state.players[0];
        if (game.advance(1).advanced !== 1) break;
        state = game.snapshot().state;
        const event = state.events.find(
          (event) =>
            event.type === "delivered" &&
            event.tick === state.tick - 1 &&
            event.entityId === workerId &&
            event.receiverKind === "refinery",
        );
        const worker = state.entities.find((e) => e.id === workerId);
        if (event && worker)
          return {
            assignedOrder,
            event,
            tick: state.tick,
            workerHealth: worker.health,
            cargo: worker.cargo,
            creditGain: state.players[0].credits - before.credits,
            gatheredGain: state.players[0].gathered - before.gathered,
          };
        if (!worker || worker.health <= 0) break;
        if (
          assignedOrder?.type !== "harvest" ||
          assignedOrder.depositId !== depositId
        )
          break;
      }
      const worker = state.entities.find((e) => e.id === workerId);
      const refinery = state.entities.find((e) => e.id === refineryId);
      return {
        assignedOrder,
        tick: state.tick,
        worker: worker && {
          order: worker.order,
          cargo: worker.cargo,
          health: worker.health,
          x: worker.x,
          y: worker.y,
        },
        refinery: refinery && {
          construction: refinery.construction,
          health: refinery.health,
        },
        credits: state.players[0].credits,
        gathered: state.players[0].gathered,
      };
    },
    {
      workerId,
      refineryId: refinery!.id,
      depositId: CENTRAL_DEPOSIT_ID,
      waveTick: SURVIVAL_WAVES[0]!.tick,
    },
  );
  // Worker mined 10 standard crystals (10 cr) before redirecting to the rich central deposit (90 * 1.5 = 135 cr).
  expect(delivery).toMatchObject({
    assignedOrder: { type: "harvest", depositId: CENTRAL_DEPOSIT_ID },
    event: { amount: 145, to: SITE },
    cargo: 0,
    creditGain: 145,
    gatheredGain: 145,
  });
  expect(delivery.workerHealth).toBeGreaterThan(0);
  await page.mouse.click(site.x, site.y);
  await expect(page.locator("#selection-title")).toHaveText("Refinery");
  await capture("delivery");
  expect(errors).toEqual([]);
});
