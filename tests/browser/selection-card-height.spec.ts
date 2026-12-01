import { expect, test, type Page } from "@playwright/test";

// The selection card keeps its portrait, name, health and activity line in
// view at every window height (#861). From 900 to about 1070 px tall the
// production panel used to keep its full height and squeeze the card to an
// empty strip; now the production grid scrolls instead, down to one row.

/** Window heights inside the old gap, plus the two supported sizes. */
const SIZES = [
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1600, height: 954 },
  { width: 1600, height: 1050 },
  { width: 1920, height: 1080 },
];

/** Selects the headquarters, the Harvester or the first Sentinel. */
async function select(
  page: Page,
  kind: "headquarters" | "harvester" | "soldier",
) {
  if (kind === "headquarters") {
    await page.keyboard.press("h");
  } else {
    const point = await page.evaluate((wanted) => {
      const { entities } = window.__BAC__!.snapshot().state;
      const entity = entities.find((e) => e.owner === 0 && e.kind === wanted)!;
      return window.__BAC__!.screenPoint(entity.id);
    }, kind);
    await page.mouse.click(point!.x, point!.y);
  }
  await expect(page.locator("#selection-title")).not.toHaveText("Your forces");
}

/** Where the card's hero row and the rest of the panel sit, in pixels. */
function layout(page: Page) {
  return page.evaluate(() => {
    const card = document.querySelector<HTMLElement>(".selection-panel")!;
    const style = getComputedStyle(card);
    const box = card.getBoundingClientRect();
    const inner = {
      top: box.top + parseFloat(style.borderTopWidth),
      bottom: box.bottom - parseFloat(style.borderBottomWidth),
    };
    const rect = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect();
    const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
    const grid = [
      ...document.querySelectorAll<HTMLElement>(".production-group-grid"),
    ].find((g) => g.offsetParent !== null)!;
    const tile = grid.querySelector<HTMLElement>(".production-button")!;
    return {
      inner,
      parts: Object.fromEntries(
        [
          ".portrait-wrap",
          "#selection-title",
          ".health-track",
          "#selection-description",
        ].map((selector) => {
          const r = rect(selector);
          return [selector, { top: r.top, bottom: r.bottom }];
        }),
      ),
      sidebarOverflow: sidebar.scrollHeight - sidebar.clientHeight,
      gridHeight: grid.clientHeight,
      tileHeight: tile.getBoundingClientRect().height,
      queueHeight: rect("#queue").height,
    };
  });
}

for (const { width, height } of SIZES)
  test(`shows the selection card's portrait, name, health and activity at ${width}×${height}`, async ({
    page,
  }, info) => {
    // Each test sets its own window, so a second project would only repeat it.
    test.skip(info.project.name !== "desktop", "Sizes are set by the test");
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    await page.getByRole("button", { name: /^Start skirmish/ }).click();
    await page.waitForFunction(
      () =>
        window.__BAC__!.viewDrawn() &&
        window.__BAC__!.snapshot().state.tick > 2,
    );

    for (const kind of ["headquarters", "harvester", "soldier"] as const) {
      await select(page, kind);
      const {
        inner,
        parts,
        sidebarOverflow,
        gridHeight,
        tileHeight,
        queueHeight,
      } = await layout(page);
      for (const [selector, part] of Object.entries(parts)) {
        expect(part.top, `${kind}: ${selector} top`).toBeGreaterThanOrEqual(
          inner.top - 0.5,
        );
        expect(part.bottom, `${kind}: ${selector} bottom`).toBeLessThanOrEqual(
          inner.bottom + 0.5,
        );
      }
      // The panel itself never scrolls; the grid keeps at least one whole row
      // and the queue its 48px.
      expect(sidebarOverflow, `${kind}: sidebar overflow`).toBeLessThanOrEqual(
        0,
      );
      expect(gridHeight, `${kind}: grid height`).toBeGreaterThanOrEqual(
        tileHeight,
      );
      const queueEmpty = await page
        .locator("#queue")
        .evaluate((queue) => queue.classList.contains("is-empty"));
      if (queueEmpty)
        expect(queueHeight, `${kind}: empty queue height`).toBe(0);
      else
        expect(
          queueHeight,
          `${kind}: populated queue height`,
        ).toBeGreaterThanOrEqual(48);
    }
  });

// Tunnel planning copy sits above the hero row. A fixed 84px / 180px
// min-height used to win over --selection-card-min and clip HQ details.
for (const { width, height } of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
])
  test(`keeps HQ portrait readable while planning a shared tunnel at ${width}×${height}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "desktop", "Sizes are set by the test");
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    await page.getByRole("button", { name: /^Start skirmish/ }).click();
    await page.waitForFunction(
      () =>
        window.__BAC__!.viewDrawn() &&
        window.__BAC__!.snapshot().state.tick > 2,
    );

    await select(page, "headquarters");
    await page.locator("#build-tunnel").click();
    await expect(page.locator("#build-tunnel")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator("#tunnel-quote")).toBeVisible();
    await expect(page.locator("#tunnel-quote")).toContainText(
      "Choose two legal entrances",
    );

    const measured = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>(".selection-panel")!;
      return {
        cssMin: getComputedStyle(card).minHeight,
        varMin: card.style.getPropertyValue("--selection-card-min").trim(),
      };
    });
    const varPx = Number.parseFloat(measured.varMin);
    const cssPx = Number.parseFloat(measured.cssMin);
    expect(varPx, "measured --selection-card-min").toBeGreaterThan(0);
    expect(
      cssPx,
      "computed min-height respects measurement",
    ).toBeGreaterThanOrEqual(varPx - 0.5);

    const { inner, parts, sidebarOverflow } = await layout(page);
    for (const [selector, part] of Object.entries(parts)) {
      expect(part.top, `tunnel: ${selector} top`).toBeGreaterThanOrEqual(
        inner.top - 0.5,
      );
      expect(part.bottom, `tunnel: ${selector} bottom`).toBeLessThanOrEqual(
        inner.bottom + 0.5,
      );
    }
    expect(sidebarOverflow, "tunnel: sidebar overflow").toBeLessThanOrEqual(0);
  });

for (const { width, height } of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
])
  test(`keeps .selection-hero pinned while scrolling and activating Dig trench at ${width}×${height} (#888)`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "desktop", "Sizes are set by the test");
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    await page.getByRole("button", { name: /^Start skirmish/ }).click();
    await page.waitForFunction(
      () =>
        window.__BAC__!.viewDrawn() &&
        window.__BAC__!.snapshot().state.tick > 2,
    );

    await select(page, "soldier");
    const digTrench = page.locator("#dig-trench");
    await expect(digTrench).toBeVisible();

    // Reach Dig trench via focus scrolling, then scroll the card further and click it.
    await digTrench.focus();
    await digTrench.click();
    await expect(digTrench).toHaveAttribute("aria-pressed", "true");

    const minBefore = await page.evaluate(() =>
      document
        .querySelector<HTMLElement>(".selection-panel")!
        .style.getPropertyValue("--selection-card-min"),
    );

    // Explicitly scroll both the selection card and its action grid to test pinning.
    await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>(".selection-panel")!;
      card.scrollTop = card.scrollHeight;
      const dig = document.getElementById("dig-trench")!;
      dig.scrollIntoView({ block: "nearest" });
    });

    await page.screenshot({
      path: info.outputPath(`sentinel-dig-trench-${width}x${height}.png`),
      animations: "disabled",
    });

    const check = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>(".selection-panel")!;
      const hero = card.querySelector<HTMLElement>(".selection-hero")!;
      const dig = document.getElementById("dig-trench")!;
      const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
      const style = getComputedStyle(card);
      const box = card.getBoundingClientRect();
      const inner = {
        top: box.top + parseFloat(style.borderTopWidth),
        bottom: box.bottom - parseFloat(style.borderBottomWidth),
      };
      const heroRect = hero.getBoundingClientRect();
      const digRect = dig.getBoundingClientRect();
      const hit = document.elementFromPoint(
        digRect.left + digRect.width / 2,
        digRect.top + digRect.height / 2,
      );
      const parts = Object.fromEntries(
        [
          ".portrait-wrap",
          "#selection-title",
          ".health-track",
          "#selection-description",
        ].map((selector) => {
          const r = card.querySelector(selector)!.getBoundingClientRect();
          return [selector, { top: r.top, bottom: r.bottom }];
        }),
      );
      return {
        inner,
        heroTop: heroRect.top,
        heroBottom: heroRect.bottom,
        parts,
        digTop: digRect.top,
        digBottom: digRect.bottom,
        digUnobscured: hit !== null && dig.contains(hit),
        sidebarOverflow: sidebar.scrollHeight - sidebar.clientHeight,
        minAfter: card.style.getPropertyValue("--selection-card-min"),
      };
    });

    for (const [selector, part] of Object.entries(check.parts)) {
      expect(part.top, `${selector} top`).toBeGreaterThanOrEqual(
        check.inner.top - 0.5,
      );
      expect(part.bottom, `${selector} bottom`).toBeLessThanOrEqual(
        check.inner.bottom + 0.5,
      );
    }
    expect(check.heroTop).toBeGreaterThanOrEqual(check.inner.top - 0.5);
    expect(check.heroTop).toBeLessThanOrEqual(check.inner.top + 0.5);
    expect(check.digTop).toBeGreaterThanOrEqual(check.heroBottom - 0.5);
    expect(check.digBottom).toBeLessThanOrEqual(check.inner.bottom + 0.5);
    expect(check.digUnobscured).toBe(true);
    expect(check.sidebarOverflow).toBeLessThanOrEqual(0);
    expect(check.minAfter).toBe(minBefore);
  });
