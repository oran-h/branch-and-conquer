import { expect, test, type Page, type TestInfo } from "@playwright/test";

interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
interface Layout {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  overlay: Rect;
  card: Rect;
  controls: { name: string; rect: Rect }[];
}

/** Opens the main menu and waits until its card is laid out with final fonts. */
async function openMenu(page: Page) {
  await page.goto("/");
  await expect(page.locator("#start-screen .start-card")).toBeVisible();
  // battle.ready can take longer than the default expect budget under load.
  await expect(page.locator("#start")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Overlay scroll metrics plus the rects of every visible control, as loaded. */
const menuLayout = (page: Page): Promise<Layout> =>
  page.locator("#start-screen").evaluate((overlay) => {
    const rect = (element: Element) => {
      const box = element.getBoundingClientRect();
      return {
        top: box.top,
        bottom: box.bottom,
        left: box.left,
        right: box.right,
      };
    };
    const controls = [
      ...overlay.querySelectorAll<HTMLElement>(
        "button, select, .start-footnote",
      ),
    ]
      .filter((element) => element.checkVisibility())
      .map((element) => ({
        name: `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : `.${element.className}`} "${element.innerText.trim().split("\n")[0]}"`,
        rect: rect(element),
      }));
    return {
      scrollTop: overlay.scrollTop,
      scrollHeight: overlay.scrollHeight,
      clientHeight: overlay.clientHeight,
      overlay: rect(overlay),
      card: rect(overlay.querySelector(".start-card")!),
      controls,
    };
  });

/** Every menu control is fully visible on load, without scrolling. */
async function expectMenuFits(page: Page, info: TestInfo, name: string) {
  const viewport = page.viewportSize()!;
  const where = `viewport ${viewport.width}x${viewport.height}`;
  const layout = await menuLayout(page);
  await page.screenshot({ path: info.outputPath(name) });

  // Guard against a silently empty selector match.
  const names = layout.controls.map((control) => control.name).join(", ");
  for (const id of [
    "mode-skirmish",
    "mode-survival",
    "mode-naval",
    "difficulty-normal",
    "difficulty-hard",
    "change-map",
    "open-advanced-setup",
    "start",
    "menu-settings",
    "menu-help-toggle",
    "menu-tools-toggle",
  ])
    expect(names, `#${id} visible (${where})`).toContain(`#${id}`);

  // List every clipped control at once so a failure names all of them.
  const visible = layout.overlay;
  const clipped = layout.controls
    .filter(
      ({ rect }) =>
        rect.top < visible.top - 0.5 ||
        rect.bottom > visible.bottom + 0.5 ||
        rect.left < visible.left - 0.5 ||
        rect.right > visible.right + 0.5,
    )
    .map(({ name: control, rect }) => `${control} ${JSON.stringify(rect)}`);
  expect
    .soft(
      clipped,
      `controls outside #start-screen ${JSON.stringify(visible)} (${where})`,
    )
    .toEqual([]);

  expect.soft(layout.scrollTop, `#start-screen scrollTop (${where})`).toBe(0);
  expect
    .soft(
      layout.scrollHeight,
      `#start-screen scrollHeight ${layout.scrollHeight} > clientHeight ${layout.clientHeight} (${where})`,
    )
    .toBeLessThanOrEqual(layout.clientHeight);

  // The card keeps a visible gap below the topbar instead of touching it.
  expect(
    layout.card.top,
    `card top ${layout.card.top} below overlay top ${visible.top} (${where})`,
  ).toBeGreaterThanOrEqual(visible.top + 4);
}

test("main menu fits the configured viewport without scrolling", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openMenu(page);
  const { width, height } = page.viewportSize()!;
  await expectMenuFits(page, info, `main-menu-${width}x${height}.png`);
  expect(errors).toEqual([]);
});

test("main menu stays scroll-free while Advanced setup is open", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "One Advanced-open fit check covers this case.",
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  await openMenu(page);
  await page.locator("#open-advanced-setup").click();
  await expect(page.locator("#advanced-setup-dialog")).toBeVisible();
  const scroll = await page.locator("#start-screen").evaluate((overlay) => ({
    delta: overlay.scrollHeight - overlay.clientHeight,
    startVisible: (() => {
      const start = document.getElementById("start");
      if (!start) return false;
      const rect = start.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    })(),
  }));
  await page.screenshot({
    path: info.outputPath("main-menu-1366x768-advanced-open.png"),
  });
  expect(scroll.delta).toBeLessThanOrEqual(0);
  expect(scroll.startVisible).toBe(true);
  expect(errors).toEqual([]);
});

// 1440x700 uses the tightest step; 1280x732 sits just above responsive.css's
// 730 px boundary, where the first compact step alone used to overflow.
for (const { width, height } of [
  { width: 1440, height: 700 },
  { width: 1280, height: 732 },
]) {
  test(`main menu fits a short ${width}x${height} laptop viewport without scrolling`, async ({
    page,
  }, info) => {
    test.skip(
      info.project.name !== "desktop",
      "One short-viewport run covers this case.",
    );
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height });
    await openMenu(page);
    await expectMenuFits(page, info, `main-menu-${width}x${height}.png`);
    expect(errors).toEqual([]);
  });
}
