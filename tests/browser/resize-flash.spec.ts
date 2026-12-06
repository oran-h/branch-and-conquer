import { expect, test, type Page } from "@playwright/test";

// Resizing the Command panel must not show a cleared battlefield (#875).
// Resizing the renderer clears its canvas. When that happened inside an
// animation-frame callback that ran after the game had already drawn the
// frame, the browser showed the cleared canvas: a black flash on every step.
//
// The page wraps requestAnimationFrame so it knows which frame's callbacks
// are running, and records each WebGL draw call and each change to the canvas
// size with that frame (or none, outside the callbacks). A resize inside a
// frame's callbacks that follows a draw of that frame, with no draw after it,
// leaves that frame blank. A resize outside the callbacks is drawn by the
// next frame before it is shown.

declare global {
  interface Window {
    __resizeLog?: Array<[kind: "draw" | "resize", frame: number | null]>;
  }
}

async function recordFrames(page: Page) {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#game canvas")!;
    const gl = (canvas.getContext("webgl2") ??
      canvas.getContext("webgl")) as WebGLRenderingContext;
    const log: NonNullable<Window["__resizeLog"]> = [];
    window.__resizeLog = log;
    // The game asks for its next frame on every frame, so it picks this up.
    let depth = 0;
    let current = 0;
    let lastTime: number | null = null;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      request((time) => {
        if (time !== lastTime) {
          lastTime = time;
          current++;
        }
        depth++;
        try {
          callback(time);
        } finally {
          depth--;
        }
      });
    const frame = () => (depth > 0 ? current : null);
    for (const name of ["drawElements", "drawArrays"] as const) {
      const original = gl[name].bind(gl) as (...args: unknown[]) => void;
      (gl as unknown as Record<string, unknown>)[name] = (
        ...args: unknown[]
      ) => {
        log.push(["draw", frame()]);
        original(...args);
      };
    }
    const width = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      "width",
    )!;
    Object.defineProperty(canvas, "width", {
      configurable: true,
      get() {
        return width.get!.call(this);
      },
      set(value: number) {
        log.push(["resize", frame()]);
        width.set!.call(this, value);
      },
    });
  });
}

/** Resizes, and blank frames among them, since the log was last cleared. */
async function takeFrames(page: Page) {
  return page.evaluate(() => {
    const log = window.__resizeLog!.splice(0);
    let resizes = 0;
    let blank = 0;
    log.forEach(([kind, frame], i) => {
      if (kind !== "resize") return;
      resizes++;
      if (frame === null) return;
      const drawnBefore = log
        .slice(0, i)
        .some(([k, f]) => k === "draw" && f === frame);
      const drawnAfter = log
        .slice(i + 1)
        .some(([k, f]) => k === "draw" && f === frame);
      if (drawnBefore && !drawnAfter) blank++;
    });
    return { resizes, blank };
  });
}

/** Lets a few frames pass so every pending resize and draw has happened. */
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let frames = 4;
        const tick = () => (--frames ? requestAnimationFrame(tick) : resolve());
        requestAnimationFrame(tick);
      }),
  );

test("resizing the Command panel never shows a blank battlefield frame", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("bac-sidebar-width"));
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await recordFrames(page);
  const divider = page.locator("#sidebar-divider");
  await divider.focus();
  await settle(page);
  await takeFrames(page);

  // Keyboard steps in both directions, a large step and Home reset.
  for (const key of [
    "ArrowLeft",
    "ArrowLeft",
    "Shift+ArrowLeft",
    "ArrowRight",
    "Home",
  ]) {
    await page.keyboard.press(key);
    await settle(page);
    const frames = await takeFrames(page);
    expect(frames.resizes, key).toBeGreaterThan(0);
    expect(frames.blank, key).toBe(0);
  }

  // A pointer drag.
  const box = (await divider.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  const dragged = await takeFrames(page);
  expect(dragged.resizes).toBeGreaterThan(0);
  expect(dragged.blank).toBe(0);

  // The canvas still fills the battlefield after every step.
  await page.waitForFunction(() => {
    const field = document.querySelector(".battlefield")!;
    const canvas = document.querySelector("#game canvas")!;
    return (
      Math.abs(
        canvas.getBoundingClientRect().width -
          field.getBoundingClientRect().width,
      ) <= 1
    );
  });
});
