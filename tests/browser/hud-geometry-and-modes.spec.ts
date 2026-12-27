import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type { GameView } from "../../apps/web/src/game/session";
import type { spawnEntity as SpawnEntity } from "../../packages/simulation/src/entities";

const entitiesModuleUrl =
  "/@fs/" +
  resolve("packages/simulation/src/entities.ts").replaceAll("\\", "/");

interface CapabilityFixtureIds {
  soldierId: number;
  bridgelayerId: number;
  bulldozerId: number;
  cryoId: number;
  transportId: number;
  engineerId: number;
  sniperTowerId: number;
}

async function stageCapabilityRoster(
  page: Page,
): Promise<CapabilityFixtureIds> {
  return page.evaluate(async (entitiesPath) => {
    const sessionPath = "/src/game/session.ts";
    const { view }: { view: GameView } = await import(
      /* @vite-ignore */ sessionPath
    );
    const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
      /* @vite-ignore */ entitiesPath
    );
    view.state.players[0]!.credits = 3500;
    // Keep opponent HQ alive without background AI army combat stealing SwiftShader CPU.
    view.state.players[1]!.credits = 0;
    view.state.entities = view.state.entities.filter(
      (e) => e.owner === 0 || e.kind === "headquarters",
    );
    const hq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;

    const soldier = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    const bridgelayer = spawnEntity(view.state, "pontoon-bridgelayer", 0, {
      x: hq.x + 3000,
      y: hq.y + 2000,
    });
    const bulldozer = spawnEntity(view.state, "bulldozer", 0, {
      x: hq.x + 4000,
      y: hq.y + 2000,
    });
    const cryo = spawnEntity(view.state, "cryo-trooper", 0, {
      x: hq.x + 5000,
      y: hq.y + 2000,
    });
    if (cryo.weapon) cryo.weapon.nextAttack = 0;

    const transport = spawnEntity(view.state, "troop-transport", 0, {
      x: hq.x + 3000,
      y: hq.y + 3500,
    });
    const passenger = spawnEntity(view.state, "soldier", 0, {
      x: hq.x + 3200,
      y: hq.y + 3500,
    });
    view.state.entities = view.state.entities.filter(
      (e) => e.id !== passenger.id,
    );
    transport.passengers = [passenger];

    const engineer = spawnEntity(view.state, "engineer", 0, {
      x: hq.x + 4500,
      y: hq.y + 3500,
    });
    const sniperTower = spawnEntity(view.state, "sniper-tower", 0, {
      x: hq.x + 2500,
      y: hq.y - 2500,
    });
    sniperTower.construction = 0;
    sniperTower.health = Math.max(1, sniperTower.maxHealth - 20);

    return {
      soldierId: soldier.id,
      bridgelayerId: bridgelayer.id,
      bulldozerId: bulldozer.id,
      cryoId: cryo.id,
      transportId: transport.id,
      engineerId: engineer.id,
      sniperTowerId: sniperTower.id,
    };
  }, entitiesModuleUrl);
}

async function selectEntities(page: Page, ids: number[]) {
  await page.evaluate(async (nextIds) => {
    const sessionPath = "/src/game/session.ts";
    const { setSelection } = await import(/* @vite-ignore */ sessionPath);
    setSelection(nextIds);
  }, ids);
  await page.evaluate(
    () =>
      new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      ),
  );
}

async function readActiveTargetingModes(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const load = (modPath: string) => import(/* @vite-ignore */ modPath);
    const session = (await load("/src/game/session.ts")) as {
      view: { attackMode: boolean; patrolMode: boolean };
    };
    const pan = (await load("/src/input/pan-mode.ts")) as {
      panModeActive: () => boolean;
    };
    const building = (await load("/src/input/building.ts")) as {
      placingBuilding: () => string | undefined;
    };
    const airstrike = (await load("/src/input/airstrike.ts")) as {
      targetingAirstrike: () => boolean;
    };
    const pontoon = (await load("/src/input/pontoon.ts")) as {
      targetingPontoon: () => boolean;
    };
    const clearing = (await load("/src/input/clearing.ts")) as {
      targetingClearObstacle: () => boolean;
    };
    const freeze = (await load("/src/input/freeze-shot.ts")) as {
      targetingFreezeShot: () => boolean;
    };

    const active: string[] = [];
    if (pan.panModeActive()) active.push("pan");
    if (building.placingBuilding() !== undefined) active.push("placement");
    if (airstrike.targetingAirstrike()) active.push("airstrike");
    if (pontoon.targetingPontoon()) active.push("pontoon");
    if (clearing.targetingClearObstacle()) active.push("clear-obstacle");
    if (freeze.targetingFreezeShot()) active.push("freeze-shot");
    if (session.view.attackMode) active.push("attack-move");
    if (session.view.patrolMode) active.push("patrol");
    return active;
  });
}

test("specialized capability cards fit at 1366x768 and 1920x1080 without outer scroll or overlap (#1046)", async ({
  page,
}, testInfo) => {
  // Reuse one warmed SwiftShader WebGL session across both desktop resolutions (#68).
  test.skip(
    testInfo.project.name !== "desktop",
    "Exercises both 1366x768 and 1920x1080 viewports in one warmed WebGL session",
  );
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#produce-soldier")).toBeEnabled();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const ids = await stageCapabilityRoster(page);

  const selectionCases: Array<{
    label: string;
    ids: number[];
    expectedMoreOrderButton: string;
  }> = [
    {
      label: "pontoon-bridgelayer",
      ids: [ids.bridgelayerId],
      expectedMoreOrderButton: "#build-pontoon",
    },
    {
      label: "bulldozer",
      ids: [ids.bulldozerId],
      expectedMoreOrderButton: "#clear-obstacle",
    },
    {
      label: "cryo-trooper",
      ids: [ids.cryoId],
      expectedMoreOrderButton: "#freeze-shot",
    },
    {
      label: "troop-transport",
      ids: [ids.transportId],
      expectedMoreOrderButton: "#unload",
    },
    {
      label: "sniper-tower",
      ids: [ids.sniperTowerId],
      expectedMoreOrderButton: "#repair",
    },
    {
      label: "mixed-specialists",
      ids: [ids.soldierId, ids.bridgelayerId, ids.bulldozerId, ids.engineerId],
      expectedMoreOrderButton: "#build-pontoon",
    },
  ];

  for (const vp of [
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
  ] as const) {
    await page.setViewportSize(vp);
    await page.evaluate(
      () =>
        new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        ),
    );
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    const vpTag = `${vp.width}x${vp.height}`;

    for (const item of selectionCases) {
      await selectEntities(page, item.ids);
      const toggle = page.locator("#more-orders-toggle");
      await expect(toggle).toBeVisible();
      if ((await toggle.getAttribute("aria-expanded")) !== "true") {
        await toggle.click();
      }
      const morePanel = page.locator("#more-orders-panel");
      await expect(morePanel).toBeVisible();
      const targetBtn = page.locator(item.expectedMoreOrderButton);
      await expect(targetBtn).toBeVisible();
      await targetBtn.scrollIntoViewIfNeeded();

      const audit = await page.evaluate((buttonSelector) => {
        const docOverflowX =
          document.documentElement.scrollWidth - window.innerWidth;
        const docOverflowY =
          document.documentElement.scrollHeight - window.innerHeight;
        const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
        const sidebarOverflow = sidebar.scrollHeight - sidebar.clientHeight;

        const sidebarSections = [
          ".selection-panel",
          "#more-orders-panel",
          ".production-panel",
          "#select-army",
          ".minimap-panel",
        ]
          .map((sel) => {
            const el = document.querySelector<HTMLElement>(sel);
            if (!el || el.hidden) return null;
            const r = el.getBoundingClientRect();
            return r.height > 0
              ? {
                  sel,
                  left: r.left,
                  right: r.right,
                  top: r.top,
                  bottom: r.bottom,
                }
              : null;
          })
          .filter(
            (
              x,
            ): x is {
              sel: string;
              left: number;
              right: number;
              top: number;
              bottom: number;
            } => x !== null,
          );

        const overlaps: string[] = [];
        for (let i = 0; i < sidebarSections.length - 1; i++) {
          const cur = sidebarSections[i]!;
          const next = sidebarSections[i + 1]!;
          if (cur.bottom > next.top + 1.5) {
            overlaps.push(
              `${cur.sel}(bottom=${cur.bottom.toFixed(1)}) > ${next.sel}(top=${next.top.toFixed(1)})`,
            );
          }
        }

        const chromePanels = [
          ...sidebarSections,
          ...[".topbar", ".objective", "#statusbar"]
            .map((sel) => {
              const el = document.querySelector<HTMLElement>(sel);
              if (!el || el.hidden) return null;
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0
                ? {
                    sel,
                    left: r.left,
                    right: r.right,
                    top: r.top,
                    bottom: r.bottom,
                  }
                : null;
            })
            .filter(
              (
                x,
              ): x is {
                sel: string;
                left: number;
                right: number;
                top: number;
                bottom: number;
              } => x !== null,
            ),
        ];
        for (let i = 0; i < chromePanels.length; i++) {
          for (let j = i + 1; j < chromePanels.length; j++) {
            const a = chromePanels[i]!;
            const b = chromePanels[j]!;
            if (
              a.left < b.right - 1.5 &&
              b.left < a.right - 1.5 &&
              a.top < b.bottom - 1.5 &&
              b.top < a.bottom - 1.5
            ) {
              overlaps.push(`2D overlap: ${a.sel} <-> ${b.sel}`);
            }
          }
        }

        const btn = document.querySelector<HTMLElement>(buttonSelector)!;
        const btnRect = btn.getBoundingClientRect();
        const panelRect = document
          .getElementById("more-orders-panel")!
          .getBoundingClientRect();
        const cx = btnRect.left + btnRect.width / 2;
        const cy = btnRect.top + btnRect.height / 2;
        const hit = document.elementFromPoint(cx, cy);

        return {
          docOverflowX,
          docOverflowY,
          sidebarOverflow,
          overlaps,
          btnWidth: btnRect.width,
          btnHeight: btnRect.height,
          withinMorePanel:
            btnRect.top >= panelRect.top - 1 &&
            btnRect.bottom <= panelRect.bottom + 1,
          clickable: hit !== null && btn.contains(hit),
        };
      }, item.expectedMoreOrderButton);

      expect(
        audit.docOverflowX,
        `${vpTag} ${item.label} docOverflowX`,
      ).toBeLessThanOrEqual(0);
      expect(
        audit.docOverflowY,
        `${vpTag} ${item.label} docOverflowY`,
      ).toBeLessThanOrEqual(0);
      expect(
        audit.sidebarOverflow,
        `${vpTag} ${item.label} sidebarOverflow`,
      ).toBeLessThanOrEqual(0);
      expect(audit.overlaps, `${vpTag} ${item.label} section overlaps`).toEqual(
        [],
      );
      expect(
        audit.btnWidth,
        `${vpTag} ${item.label} button width`,
      ).toBeGreaterThanOrEqual(24);
      expect(
        audit.btnHeight,
        `${vpTag} ${item.label} button height`,
      ).toBeGreaterThanOrEqual(24);
      expect(audit.withinMorePanel, `${vpTag} ${item.label} within panel`).toBe(
        true,
      );
      expect(audit.clickable, `${vpTag} ${item.label} hit-test`).toBe(true);

      if (item.label === "mixed-specialists") {
        await page.screenshot({
          path: testInfo.outputPath(`hud-mixed-specialists-${vpTag}.png`),
          animations: "disabled",
        });
      }
    }
  }

  expect(errors).toEqual([]);
});

test("exclusive input-mode transitions, Escape, selection switch, and right-drag cancel leave zero stale state (#1046)", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Input-mode state-machine transitions are viewport-independent",
  );
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#produce-soldier")).toBeEnabled();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const ids = await stageCapabilityRoster(page);

  // 1. Mutual-exclusion chain across Pan -> Build Placement -> Airstrike -> Attack-Move -> Patrol -> Pontoon -> Clear -> Freeze
  await page.locator("#pan-mode").click();
  expect(await readActiveTargetingModes(page)).toEqual(["pan"]);
  await expect(page.locator("#pan-mode")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-turret").click();
  expect(await readActiveTargetingModes(page)).toEqual(["placement"]);
  await expect(page.locator("#pan-mode")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator("#build-turret")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.locator("#production-group-toggle-abilities").click();
  await page.locator("#airstrike").click();
  expect(await readActiveTargetingModes(page)).toEqual(["airstrike"]);
  await expect(page.locator("#build-turret")).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  await selectEntities(page, [ids.soldierId, ids.bridgelayerId]);
  await page.locator("#attack-move").click();
  expect(await readActiveTargetingModes(page)).toEqual(["attack-move"]);

  await page.locator("#patrol").click();
  expect(await readActiveTargetingModes(page)).toEqual(["patrol"]);
  await expect(page.locator("#patrol")).toHaveAttribute("aria-pressed", "true");

  await page.locator("#more-orders-toggle").click();
  // Activate via keyboard focus + Enter (#483 releases pointer-click focus on sidebar buttons)
  await page.locator("#build-pontoon").focus();
  await page.keyboard.press("Enter");
  expect(await readActiveTargetingModes(page)).toEqual(["pontoon"]);
  await expect(page.locator("#patrol")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator("#build-pontoon")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#build-pontoon")).toBeFocused();

  // 2. Escape cancels armed Pontoon mode first (keeping tray open & focus inside), then 2nd Escape closes tray & restores focus to opener
  await page.keyboard.press("Escape");
  expect(await readActiveTargetingModes(page)).toEqual([]);
  await expect(page.locator("#build-pontoon")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator("#more-orders-panel")).toBeVisible();
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).toEqual([ids.soldierId, ids.bridgelayerId]);

  await page.keyboard.press("Escape");
  await expect(page.locator("#more-orders-panel")).toBeHidden();
  await expect(page.locator("#more-orders-toggle")).toBeFocused();
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).toEqual([ids.soldierId, ids.bridgelayerId]);

  // 3. Selection switch automatically disarms unit-specific targeting modes
  await page.locator("#more-orders-toggle").click();
  await page.locator("#build-pontoon").click();
  expect(await readActiveTargetingModes(page)).toEqual(["pontoon"]);
  await selectEntities(page, [ids.cryoId]);
  expect(await readActiveTargetingModes(page)).toEqual([]);

  if (
    (await page
      .locator("#more-orders-toggle")
      .getAttribute("aria-expanded")) !== "true"
  ) {
    await page.locator("#more-orders-toggle").click();
  }
  await page.locator("#freeze-shot").click();
  expect(await readActiveTargetingModes(page)).toEqual(["freeze-shot"]);
  await selectEntities(page, [ids.bulldozerId]);
  expect(await readActiveTargetingModes(page)).toEqual([]);

  // 4. Right-click and right-drag on the battlefield canvas cancel armed modes cleanly
  if (
    (await page
      .locator("#more-orders-toggle")
      .getAttribute("aria-expanded")) !== "true"
  ) {
    await page.locator("#more-orders-toggle").click();
  }
  await page.locator("#clear-obstacle").click();
  expect(await readActiveTargetingModes(page)).toEqual(["clear-obstacle"]);

  const canvasPoint = await page.evaluate(() => {
    const game = document.getElementById("game")!.getBoundingClientRect();
    for (const [fx, fy] of [
      [0.35, 0.5],
      [0.45, 0.55],
      [0.3, 0.6],
    ] as const) {
      const x = Math.round(game.left + game.width * fx);
      const y = Math.round(game.top + game.height * fy);
      if (document.elementFromPoint(x, y)?.closest("#game")) {
        return { x, y };
      }
    }
    throw new Error("No unobstructed #game point found");
  });

  await page.mouse.click(canvasPoint.x, canvasPoint.y, { button: "right" });
  expect(await readActiveTargetingModes(page)).toEqual([]);

  // Right-drag while Pontoon targeting is armed cancels Pontoon without leaking into right-drag Line Deploy
  await selectEntities(page, [ids.bridgelayerId]);
  if (
    (await page
      .locator("#more-orders-toggle")
      .getAttribute("aria-expanded")) !== "true"
  ) {
    await page.locator("#more-orders-toggle").click();
  }
  await page.locator("#build-pontoon").click();
  expect(await readActiveTargetingModes(page)).toEqual(["pontoon"]);
  await page.mouse.move(canvasPoint.x, canvasPoint.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(canvasPoint.x + 28, canvasPoint.y + 18, { steps: 3 });
  await page.mouse.up({ button: "right" });
  expect(await readActiveTargetingModes(page)).toEqual([]);
  expect(
    await page.evaluate(
      (bid) =>
        window.__BAC__!.snapshot().state.entities.find((e) => e.id === bid)
          ?.order.type,
      ids.bridgelayerId,
    ),
  ).toBe("idle");

  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-turret").click();
  expect(await readActiveTargetingModes(page)).toEqual(["placement"]);
  await page.mouse.click(canvasPoint.x, canvasPoint.y, { button: "right" });
  expect(await readActiveTargetingModes(page)).toEqual([]);

  expect(errors).toEqual([]);
});
