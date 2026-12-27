import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type { view as GameView } from "../../apps/web/src/game/session";
import type { spawnEntity as SpawnEntity } from "../../packages/simulation/src/entities";
import { clickCanvasAt } from "./canvas-input";
import { openResultDetails } from "./menu-helpers";
import { productionGroupOf } from "../../apps/web/src/ui/production-groups";

async function bottomEdge(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!.y + box!.height;
}

async function tabToId(page: Page, targetId: string, maxTabs = 25) {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    const active = await page.evaluate(() => document.activeElement?.id ?? "");
    if (active === targetId) return;
  }
  throw new Error(
    `Native Tab did not reach #${targetId} within ${maxTabs} keys`,
  );
}

test("Port shows Ships and returning to HQ restores the previous active tab", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#mode-naval").click();
  await page.locator("#start").click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.locator("#production-group-toggle-support").click();
  await expect(page.locator("#production-active-tab")).toHaveText("Support");

  const simulation =
    "/@fs/" +
    resolve("packages/simulation/src/entities.ts").replaceAll("\\", "/");
  const portId = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof GameView } = await import(
      /* @vite-ignore */ session
    );
    const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
      /* @vite-ignore */ path
    );
    const hq = view.state.entities.find((entity) => entity.id === 1)!;
    return spawnEntity(view.state, "port", 0, {
      x: hq.x + 5000,
      y: hq.y + 3000,
    }).id;
  }, simulation);
  await clickCanvasAt(
    page,
    await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, portId),
  );
  await expect(page.locator("#production-title")).toHaveText("Port production");
  await expect(page.locator("#production-grid")).toHaveAttribute(
    "data-producer",
    "naval-port",
  );
  await expect(page.locator("#production-group-toggle-support")).toBeVisible();
  await expect(page.locator("#production-active-tab")).toHaveText("Ships");
  await expect(page.locator("#production-group-body-ships")).toBeVisible();

  await clickCanvasAt(
    page,
    await page.evaluate(() => window.__BAC__!.screenPoint(1)!),
  );
  await expect(page.locator("#production-title")).toHaveText("Base production");
  await expect(page.locator("#production-grid")).toHaveAttribute(
    "data-producer",
    "headquarters",
  );
  await expect(page.locator("#production-active-tab")).toHaveText("Support");
  await expect(page.locator("#production-group-body-support")).toBeVisible();
  await expect(page.locator("#production-group-body-ships")).toBeHidden();
});

test("checks HUD geometry above the fold and verifies visible native focus on VICTORY / DEFEAT actions", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#produce-soldier")).toBeEnabled();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const viewport = page.viewportSize()!;
  const sidebar = page.locator(".sidebar");
  const sidebarBottom = await bottomEdge(sidebar);
  const foldLimit = Math.min(viewport.height, sidebarBottom);

  const objectiveBox = await page.locator(".objective").boundingBox();
  const armyBox = await page.locator("#select-army").boundingBox();
  const productionBox = await page.locator(".production-panel").boundingBox();
  expect(objectiveBox).not.toBeNull();
  expect(armyBox).not.toBeNull();
  expect(productionBox).not.toBeNull();

  // Battlefield objective is visible; empty selection/queue stay compact and
  // Base production + Select combat units fit inside the sidebar fold.
  expect(armyBox!.y).toBeGreaterThan(productionBox!.y);
  expect(armyBox!.y + armyBox!.height).toBeLessThanOrEqual(foldLimit);
  await expect(page.locator(".selection-panel")).toHaveClass(/\bis-empty\b/);
  await expect(page.locator("#queue")).toHaveClass(/\bis-empty\b/);
  await expect(page.locator("#production-active-tab")).toHaveText("Infantry");

  // In the settled opening unselected state, all 6 command tabs and the
  // Infantry tiles fit inside the sidebar fold without scrolling or clipping.
  for (const id of [
    "#production-group-toggle-infantry",
    "#production-group-toggle-vehicles",
    "#production-group-toggle-support",
    "#production-group-toggle-buildings",
    "#production-group-toggle-abilities",
    "#production-group-toggle-upgrades",
    "#produce-soldier",
    "#produce-shielded-sentinel",
    "#produce-attack-dog",
  ]) {
    expect(await bottomEdge(page.locator(id))).toBeLessThanOrEqual(foldLimit);
  }
  const fitsWithoutScroll = await sidebar.evaluate(
    (el) => el.scrollHeight <= el.clientHeight,
  );
  expect(fitsWithoutScroll).toBe(true);

  // Outer layout and topbar must stay free of horizontal overflow, including
  // when Idle Harvesters and History appear alongside Pause at 1366×768.
  const topbarFit = await page.evaluate(() => {
    const idle = document.getElementById("idle-harvesters");
    const hist = document.getElementById("history");
    const prevIdle = idle?.hidden;
    const prevHist = hist?.hidden;
    if (idle) idle.hidden = false;
    if (hist) hist.hidden = false;
    const docOverflow =
      document.documentElement.scrollWidth > window.innerWidth;
    const telemetry = document
      .querySelector(".topbar-telemetry")
      ?.getBoundingClientRect();
    const actions = document
      .querySelector(".top-actions")
      ?.getBoundingClientRect();
    const pause = document.getElementById("pause")?.getBoundingClientRect();
    const pauseRight = pause ? pause.right : 0;
    const telemetryOverlapsActions =
      Boolean(telemetry && actions) && telemetry!.right > actions!.left + 0.5;
    if (idle && prevIdle !== undefined) idle.hidden = prevIdle;
    if (hist && prevHist !== undefined) hist.hidden = prevHist;
    return {
      docOverflow,
      telemetryOverlapsActions,
      pauseRight,
      innerWidth: window.innerWidth,
    };
  });
  expect(topbarFit.docOverflow).toBe(false);
  expect(topbarFit.telemetryOverlapsActions).toBe(false);
  expect(topbarFit.pauseRight).toBeLessThanOrEqual(topbarFit.innerWidth);

  // Selecting combat units reveals primary orders inside the fold; secondary
  // orders open in a tray under the selection card (#939).
  await page.locator("#select-army").click();
  await expect(page.locator("#attack-move")).toBeVisible();
  expect(await bottomEdge(page.locator("#attack-move"))).toBeLessThanOrEqual(
    foldLimit,
  );
  expect(
    await bottomEdge(page.locator("#more-orders-toggle")),
  ).toBeLessThanOrEqual(foldLimit);
  await page.locator("#more-orders-toggle").click();
  await expect(page.locator("#more-orders-panel")).toBeVisible();
  expect(await bottomEdge(page.locator("#stop"))).toBeLessThanOrEqual(
    foldLimit,
  );

  // Switching to Vehicles and Support tabs reveals their buttons inside the fold.
  await page.locator("#production-group-toggle-vehicles").click();
  for (const id of ["#produce-tank", "#produce-artillery"]) {
    const button = page.locator(id);
    await expect(button).toBeVisible();
    expect(await bottomEdge(button)).toBeLessThanOrEqual(foldLimit);
  }
  await page.locator("#production-group-toggle-support").click();
  for (const id of ["#produce-harvester", "#produce-medic"]) {
    const button = page.locator(id);
    await expect(button).toBeVisible();
    expect(await bottomEdge(button)).toBeLessThanOrEqual(foldLimit);
  }

  // Selecting Headquarters shows no action buttons under HQ; abilities and
  // buildings live in their centralized command tabs above the fold.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator(".selection-panel > .order-actions")).toBeHidden();
  await page.locator("#production-group-toggle-abilities").click();
  await expect(page.locator("#airstrike")).toBeVisible();
  expect(await bottomEdge(page.locator("#airstrike"))).toBeLessThanOrEqual(
    foldLimit,
  );
  await page.locator("#production-group-toggle-buildings").click();
  await expect(page.locator("#build-sniper-tower")).toBeVisible();
  expect(
    await bottomEdge(page.locator("#build-sniper-tower")),
  ).toBeLessThanOrEqual(foldLimit);

  // Trigger VICTORY and verify native Tab/Shift+Tab focus is visibly rendered inside clip-path.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: {
        state: {
          entities: Array<{ owner: number; kind: string; health: number }>;
        };
      };
    };
    const redHq = view.state.entities.find(
      (e) => e.owner === 1 && e.kind === "headquarters",
    );
    if (redHq) redHq.health = 0;
    window.__BAC__!.advance(1);
  });
  const result = page.locator("#result-screen");
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-outcome", "victory");
  await expect(page.locator("#result-kicker")).toHaveText(
    "MISSION ACCOMPLISHED",
  );
  await expect(page.locator("#result-title")).toHaveText("Victory.");
  await openResultDetails(page);
  await expect(result.locator(".result-summary")).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("result-victory.png"),
    animations: "disabled",
  });

  const restartBtn = page.locator("#restart");
  const inspectBtn = page.locator("#inspect-battlefield");
  const menuBtn = page.locator("#result-menu");
  const restartUnfocused = await restartBtn.screenshot({
    animations: "disabled",
  });
  const inspectUnfocused = await inspectBtn.screenshot({
    animations: "disabled",
  });
  const menuUnfocused = await menuBtn.screenshot({ animations: "disabled" });

  await tabToId(page, "restart");
  expect(await restartBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );
  const restartFocused = await restartBtn.screenshot({
    animations: "disabled",
  });
  expect(restartFocused.equals(restartUnfocused)).toBe(false);

  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(
    "inspect-battlefield",
  );
  expect(await inspectBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );
  const inspectFocused = await inspectBtn.screenshot();
  expect(inspectFocused.equals(inspectUnfocused)).toBe(false);

  await tabToId(page, "result-menu");
  expect(await menuBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );
  const menuFocused = await menuBtn.screenshot();
  expect(menuFocused.equals(menuUnfocused)).toBe(false);

  await page.keyboard.press("Shift+Tab");
  // Replay actions sit between Inspect battlefield and Main menu.
  for (const replayId of ["download-replay", "watch-replay"]) {
    if ((await page.evaluate(() => document.activeElement?.id)) === replayId) {
      await page.keyboard.press("Shift+Tab");
    }
  }
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(
    "inspect-battlefield",
  );
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("restart");
  expect(await restartBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );

  // Play again via Space on natively focused #restart, then trigger DEFEAT.
  await page.keyboard.press("Space");
  await expect(result).toBeHidden();
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: {
        state: {
          entities: Array<{ owner: number; kind: string; health: number }>;
        };
      };
    };
    const blueHq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    );
    if (blueHq) blueHq.health = 0;
    window.__BAC__!.advance(1);
  });
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-outcome", "defeat");
  await expect(page.locator("#result-kicker")).toHaveText("COMMAND LOST");
  await expect(page.locator("#result-title")).toHaveText("Command lost.");
  await openResultDetails(page);
  await expect(result.locator(".result-summary")).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("result-defeat.png"),
    animations: "disabled",
  });

  // Navigate via native Tab to Main menu and activate it with Enter.
  await tabToId(page, "result-menu");
  expect(await menuBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );
  await page.keyboard.press("Enter");
  await expect(result).toBeHidden();
  await expect(page.locator("#start-screen")).toBeVisible();
});

test("keeps populated 5/5 production queue and Select combat units clear of the docked minimap", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#produce-soldier")).toBeEnabled();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // Grant enough credits for five distinct queue rows.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { state: { players: Array<{ credits: number }> } };
    };
    view.state.players[0]!.credits = 2000;
  });

  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");

  await page.locator("#produce-soldier").click();
  await expect(page.locator("#queue-count")).toHaveText("1 / 5");
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof GameView } = await import(
      /* @vite-ignore */ session
    );
    const hq = view.state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "headquarters",
    )!;
    hq.queue[0]!.remaining = hq.queue[0]!.total = 20 * 60 * 60;
  });
  for (const kind of ["tank", "harvester", "medic", "grenadier"] as const) {
    const tab = page.locator(
      `#production-group-toggle-${productionGroupOf(kind)}`,
    );
    if ((await tab.getAttribute("aria-expanded")) !== "true") await tab.click();
    await page.locator(`#produce-${kind}`).click();
  }
  await expect(page.locator("#queue-count")).toHaveText("5 / 5");

  for (const selection of ["Headquarters", "Sentinel"]) {
    if (selection === "Sentinel") {
      // Stage the unit selection directly so the fixture measures panel layout.
      await page.evaluate(async () => {
        const session = "/src/game/session.ts";
        const { view }: { view: typeof GameView } = await import(
          /* @vite-ignore */ session
        );
        const sentinel = view.state.entities.find(
          (entity) => entity.owner === 0 && entity.kind === "soldier",
        )!;
        view.selected = [sentinel.id];
      });
      await expect(page.locator("#attack-move")).toBeVisible();
    }
    await expect(page.locator("#selection-title")).toHaveText(selection);

    for (const tab of [
      "#production-group-toggle-vehicles",
      "#production-group-toggle-abilities",
      "#production-group-toggle-buildings",
      "#production-group-toggle-infantry",
    ]) {
      await page.locator(tab).click();
      const geometry = await page.evaluate(() => {
        const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
        const activeGrid = document.querySelector<HTMLElement>(
          ".production-group:not([hidden]) > .production-group-grid:not([hidden])",
        )!;
        const queue = document.getElementById("queue")!;
        const army = document.getElementById("select-army")!;
        const idle = document.getElementById("select-idle-combat");
        const follow = document.getElementById("follow-unit")!;
        const minimapPanel =
          document.querySelector<HTMLElement>(".minimap-panel")!;
        const qRect = queue.getBoundingClientRect();
        const aRect = army.getBoundingClientRect();
        const mRect = minimapPanel.getBoundingClientRect();
        const fRect = follow.getBoundingClientRect();
        const hitArmy = document.elementFromPoint(
          aRect.left + aRect.width / 2,
          aRect.top + aRect.height / 2,
        );
        const hitFollow = document.elementFromPoint(
          fRect.left + fRect.width / 2,
          fRect.top + fRect.height / 2,
        );
        let idleUnobscured = true;
        if (idle && !idle.hidden && idle.getBoundingClientRect().height > 0) {
          const iRect = idle.getBoundingClientRect();
          const hitIdle = document.elementFromPoint(
            iRect.left + iRect.width / 2,
            iRect.top + iRect.height / 2,
          );
          idleUnobscured = hitIdle !== null && idle.contains(hitIdle);
        }
        return {
          sidebarOverflow: sidebar.scrollHeight - sidebar.clientHeight,
          gridHeight: activeGrid.clientHeight,
          queueHeight: queue.clientHeight,
          queueBottom: qRect.bottom,
          armyTop: aRect.top,
          armyBottom: aRect.bottom,
          minimapTop: mRect.top,
          armyUnobscured: hitArmy !== null && army.contains(hitArmy),
          idleUnobscured,
          followUnobscured: hitFollow !== null && follow.contains(hitFollow),
          itemCount: queue.querySelectorAll(".queue-item").length,
        };
      });

      expect(geometry.itemCount).toBe(5);
      expect(geometry.sidebarOverflow).toBeLessThanOrEqual(0);
      expect(geometry.gridHeight).toBeGreaterThanOrEqual(76);
      expect(geometry.queueHeight).toBeGreaterThanOrEqual(48);
      expect(geometry.queueBottom).toBeLessThanOrEqual(geometry.armyTop + 1);
      expect(geometry.armyBottom).toBeLessThanOrEqual(geometry.minimapTop + 1);
      expect(geometry.armyUnobscured).toBe(true);
      expect(geometry.idleUnobscured).toBe(true);
      expect(geometry.followUnobscured).toBe(true);

      if (
        selection === "Sentinel" &&
        tab === "#production-group-toggle-vehicles"
      ) {
        await page.screenshot({
          path: test.info().outputPath("sentinel-vehicles-queue-5of5.png"),
          animations: "disabled",
        });
      }

      // First and last queue item cancel buttons are reachable inside the bounded queue.
      for (const cancel of [
        page.locator("#queue .queue-cancel").first(),
        page.locator("#queue .queue-cancel").last(),
      ]) {
        await cancel.scrollIntoViewIfNeeded();
        const cancelCheck = await cancel.evaluate((btn) => {
          const r = btn.getBoundingClientRect();
          const armyTop = document
            .getElementById("select-army")!
            .getBoundingClientRect().top;
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          return {
            aboveArmy: r.bottom <= armyTop + 1,
            unobscured: hit !== null && btn.contains(hit),
          };
        });
        expect(cancelCheck.aboveArmy).toBe(true);
        expect(cancelCheck.unobscured).toBe(true);
      }
    }
  }
});

test("selected infantry and vehicle titles and health fit at 1440×900", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const simulation =
    "/@fs/" +
    resolve("packages/simulation/src/entities.ts").replaceAll("\\", "/");
  const ids = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof GameView } = await import(
      /* @vite-ignore */ session
    );
    const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
      /* @vite-ignore */ path
    );
    const hq = view.state.entities.find((entity) => entity.id === 1)!;
    return [
      spawnEntity(view.state, "soldier", 0, {
        x: hq.x + 3000,
        y: hq.y + 3000,
      }).id,
      spawnEntity(view.state, "tank", 0, {
        x: hq.x + 5000,
        y: hq.y + 3000,
      }).id,
    ];
  }, simulation);

  for (const [kind, id] of ["infantry", "vehicle"].map(
    (kind, index) => [kind, ids[index]!] as const,
  )) {
    await clickCanvasAt(
      page,
      await page.evaluate((unitId) => window.__BAC__!.screenPoint(unitId)!, id),
    );
    await expect(page.locator(".selection-panel")).not.toHaveClass(
      /\bis-empty\b/,
    );
    for (const selector of [".selection-title", ".selection-health"]) {
      const { child, panel } = await page.evaluate((selector) => {
        const child = document.querySelector(selector)!.getBoundingClientRect();
        const panel = document
          .querySelector(".selection-panel")!
          .getBoundingClientRect();
        return {
          child: { top: child.top, bottom: child.bottom, height: child.height },
          panel: { top: panel.top, bottom: panel.bottom },
        };
      }, selector);
      expect(child.height, kind + " " + selector).toBeGreaterThan(0);
      expect(child.top, kind + " " + selector).toBeGreaterThanOrEqual(
        panel.top,
      );
      expect(child.bottom, kind + " " + selector).toBeLessThanOrEqual(
        panel.bottom + 1,
      );
    }
    const selectionBottom = await bottomEdge(page.locator(".selection-panel"));
    const productionTop = (await page
      .locator(".production-panel")
      .boundingBox())!.y;
    expect(selectionBottom, kind + " panel overlap").toBeLessThanOrEqual(
      productionTop,
    );
    await page.locator(".selection-panel").screenshot({
      path: test.info().outputPath("selected-" + kind + "-1440.png"),
      animations: "disabled",
    });
  }
});
