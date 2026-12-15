import { test, type Page } from "@playwright/test";

/** A viewport point, in the pixels `window.__BAC__.screenPoint` reports. */
export interface CanvasPoint {
  x: number;
  y: number;
}

/** What is on top at a viewport point. */
interface TopmostElement {
  /** Whether it is the battlefield canvas, where a native click is meant to go. */
  canvas: boolean;
  /** A short name for the element that would receive the click. */
  description: string;
}

function topmostAt(page: Page, point: CanvasPoint): Promise<TopmostElement> {
  return page.evaluate(({ x, y }): TopmostElement => {
    const element = document.elementFromPoint(x, y);
    if (!element)
      return { canvas: false, description: "nothing (outside the page)" };
    const canvas =
      element instanceof HTMLCanvasElement && !!element.closest("#game");
    const owner = element.closest("[id]");
    const name = element.tagName.toLowerCase();
    const text = (element.textContent ?? "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40);
    const inside = owner && owner !== element ? ` inside #${owner.id}` : "";
    const own = element.id ? `#${element.id}` : name;
    return {
      canvas,
      description: `${own}${inside}${text && !canvas ? ` ("${text}")` : ""}`,
    };
  }, point);
}

/**
 * A native click on the battlefield canvas that fails clearly when something
 * else covers the point. The click itself is unchanged: a real
 * `page.mouse.click`, never forced through an overlay or made to pass by
 * hiding the overlay or waiting a fixed time.
 *
 * For intended canvas input only: controls, dialogs and keyboard paths keep
 * using their own locators. When the point is covered, the test fails with
 * the covering element named (for example "#paused-banner") and its details
 * are attached to the test, instead of failing later with an unrelated
 * message such as a selection that did not change (#564).
 */
export async function clickCanvasAt(
  page: Page,
  point: CanvasPoint,
  options?: { button?: "left" | "right" | "middle" },
): Promise<void> {
  const hit = await topmostAt(page, point);
  if (!hit.canvas) {
    await test.info().attach("canvas-click-intercepted.json", {
      body: JSON.stringify({ point, hit }, null, 2),
      contentType: "application/json",
    });
    throw new Error(
      `A click at (${Math.round(point.x)}, ${Math.round(point.y)}) would hit ${hit.description}, not the battlefield canvas.`,
    );
  }
  await page.mouse.click(point.x, point.y, options);
}
