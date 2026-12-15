import { expect, test, type Page } from "@playwright/test";

/** WCAG AA contrast for small text. */
const MIN_CONTRAST = 4.5;
/** The hints were 8px before #475. */
const MIN_FONT_PX = 10;

interface Measured {
  id: string;
  fontPx: number;
  contrast: number;
}

/**
 * Contrast of each enabled button's key hint against the button's own
 * background, taking the worst colour stop of a gradient. Buttons with their
 * own hint style (the control group bar) are left out, and so are disabled
 * buttons, which WCAG exempts. A translucent background is read as opaque.
 */
function measure(page: Page, selector = "button"): Promise<Measured[]> {
  return page.evaluate((selector) => {
    const channels = (css: string) =>
      [...css.matchAll(/rgba?\(([^)]+)\)/g)].map((m) =>
        m[1]!
          .split(/[ ,/]+/)
          .slice(0, 3)
          .map(Number),
      );
    const luminance = ([r, g, b]: number[]) => {
      const [lr, lg, lb] = [r!, g!, b!].map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
    };
    const ratio = (a: number[], b: number[]) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    return [...document.querySelectorAll<HTMLButtonElement>(selector)]
      .filter(
        (button) =>
          button.querySelector("kbd") &&
          !button.disabled &&
          !button.classList.contains("control-group"),
      )
      .map((button) => {
        const kbd = getComputedStyle(button.querySelector("kbd")!);
        const style = getComputedStyle(button);
        const fill = channels(
          style.backgroundImage !== "none"
            ? style.backgroundImage
            : style.backgroundColor,
        );
        const text = channels(kbd.color)[0]!;
        return {
          id: button.id,
          fontPx: parseFloat(kbd.fontSize),
          contrast: Math.min(...fill.map((stop) => ratio(text, stop))),
        };
      });
  }, selector);
}

test("key hints are at least 10px and reach 4.5:1 on their buttons, hovered tile included (#475)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  // Headquarters selected: production tiles, Headquarters, Pause, Select army.
  await page.keyboard.press("KeyH");
  // The interface updates a frame after the key; enabled buttons only.
  for (const id of ["home", "pause", "select-army", "produce-soldier"])
    await expect(page.locator(`#${id}`)).toBeEnabled();
  const measured = new Map<string, Measured>();
  const keep = (rows: Measured[]) => {
    for (const row of rows) {
      const earlier = measured.get(row.id);
      if (!earlier || row.contrast < earlier.contrast)
        measured.set(row.id, row);
    }
  };
  keep(await measure(page));
  // Combat units selected: Attack move and Stop are enabled.
  await page.keyboard.press("KeyG");
  for (const id of ["attack-move", "stop"])
    await expect(page.locator(`#${id}`)).toBeEnabled();
  keep(await measure(page));
  // A hovered tile has the lightest background of all.
  await page.locator("#produce-soldier").hover();
  const hovered = (await measure(page, "#produce-soldier"))[0]!;
  expect(hovered.id).toBe("produce-soldier");
  measured.set("produce-soldier (hovered)", hovered);

  // Guard against the check passing because the hints went missing.
  for (const id of [
    "produce-soldier",
    "produce-tank",
    "produce-harvester",
    "select-army",
    "attack-move",
    "stop",
    "home",
    "pause",
  ])
    expect(measured.has(id), `${id} was measured`).toBe(true);

  for (const { id, fontPx, contrast } of measured.values()) {
    expect(fontPx, `${id} hint size`).toBeGreaterThanOrEqual(MIN_FONT_PX);
    expect(contrast, `${id} hint contrast`).toBeGreaterThanOrEqual(
      MIN_CONTRAST,
    );
  }
});
