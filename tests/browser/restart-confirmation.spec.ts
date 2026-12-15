import { expect, test, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import {
  clickCounts,
  countClicks,
  focusBody,
  focusedTag,
  KEYBOARD_TEST_BUDGET,
  startMatch,
  ui,
  viewFlags,
} from "./keyboard-match";
import { clickMenuUtility } from "./menu-helpers";

/**
 * The pause banner's Restart skirmish needs a second, deliberate activation
 * before it discards a running match (#191). These checks hold the paused
 * match fixed and compare it exactly, so "nothing happened" means the same
 * state object with the same contents and the same selection.
 */

const restart = (page: Page) => page.locator("#restart-match");
const nuke = (page: Page) => page.locator("#restart-nuke");
const lava = (page: Page) => page.locator("#restart-lava");
const tsunami = (page: Page) => page.locator("#restart-tsunami");
const note = (page: Page) => page.locator("#restart-note");
const banner = (page: Page) => page.locator("#paused-banner");

async function pauseFromButton(page: Page) {
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(banner(page)).toBeVisible();
}

/** Remembers the current match object, and returns its full contents. */
function markMatch(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    (window as unknown as { __match: unknown }).__match = view.state;
    return JSON.stringify(window.__BAC__!.snapshot());
  });
}

/** Whether the marked match is still current, and its contents now. */
function currentMatch(page: Page) {
  return page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const marked = (window as unknown as { __match: unknown }).__match;
    if (!marked)
      throw new Error("Record the original match before comparing it.");
    return {
      same: marked === view.state,
      contents: JSON.stringify(window.__BAC__!.snapshot()),
    };
  });
}

function setPaused(page: Page, paused: boolean) {
  return page.evaluate(async (paused) => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.paused = paused;
  }, paused);
}

async function expectUnchanged(page: Page, before: string) {
  expect(await currentMatch(page)).toEqual({ same: true, contents: before });
}

async function expectArmed(page: Page) {
  await expect(restart(page)).toHaveText("Confirm restart");
  await expect(note(page)).toContainText("Restarting discards this match");
}

async function expectDisarmed(page: Page) {
  await expect(restart(page)).toHaveText("Restart skirmish");
  await expect(note(page)).toHaveText("");
}

/**
 * Waits until the restarted match has replaced the marked one and runs. A
 * restart can block the main thread for seconds (see `keyboard-match.ts`),
 * so these use the longer interface deadline.
 */
async function expectRestarted(page: Page) {
  await ui(banner(page)).toBeHidden();
  await ui.poll(async () => (await currentMatch(page)).same).toBe(false);
  await ui(page.locator("#credits")).toHaveText("360");
  expect((await viewFlags(page)).paused).toBe(false);
}

/** Resolves after the browser has drawn `count` more frames. */
function nextFrames(page: Page, count: number) {
  return page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        const step = (left: number) =>
          left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
        step(count);
      }),
    count,
  );
}

test("one click only arms Restart skirmish; a second click restarts", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await countClicks(page, ["restart-match"]);
  const before = await markMatch(page);

  await restart(page).click();
  await expectArmed(page);
  expect(await viewFlags(page)).toEqual({ paused: true, attackMode: false });
  await expectUnchanged(page, before);

  await page.getByRole("button", { name: "Confirm restart" }).click();
  await expectRestarted(page);
  expect(await clickCounts(page)).toEqual({ "restart-match": 2 });
  // The next pause starts from the first step again.
  await pauseFromButton(page);
  await expectDisarmed(page);
  expect(errors).toEqual([]);
});

test("Escape, Space, a press or focus elsewhere, a double-click and a resumed match never restart", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  await pauseFromButton(page);
  const before = await markMatch(page);

  // Escape disarms, keeps focus on the button and the three selected units.
  await restart(page).click();
  await expectArmed(page);
  await page.keyboard.press("Escape");
  await expectDisarmed(page);
  expect(await focusedTag(page)).toBe("BUTTON");
  await expectUnchanged(page, before);

  // A held Escape: its repeats must not clear the selection either.
  await restart(page).click();
  await expectArmed(page);
  await page.keyboard.down("Escape");
  await page.keyboard.down("Escape");
  await page.keyboard.down("Escape");
  await page.keyboard.up("Escape");
  await expectDisarmed(page);
  await expectUnchanged(page, before);

  // A pointer press anywhere else disarms, even when focus stays on the
  // button (as in browsers that do not focus a clicked button).
  await restart(page).click();
  await expectArmed(page);
  await banner(page).dispatchEvent("pointerdown");
  await expectDisarmed(page);
  expect(await focusedTag(page)).toBe("BUTTON");
  await expectUnchanged(page, before);

  // Tab stays armed within the restart cluster; leaving it for Save disarms.
  await restart(page).click();
  await expectArmed(page);
  for (const control of [nuke(page), lava(page), tsunami(page)]) {
    await page.keyboard.press("Tab");
    await expect(control).toBeFocused();
    await expectArmed(page);
    await expectUnchanged(page, before);
  }
  await page.keyboard.press("Tab");
  await expect(page.locator("#pause-save")).toBeFocused();
  await expectDisarmed(page);
  await expectUnchanged(page, before);

  // An accidental double-click only arms and keeps the button stationary (#924).
  const beforeDoubleClick = (await restart(page).boundingBox())!;
  await restart(page).dblclick();
  await expectArmed(page);
  const afterDoubleClick = (await restart(page).boundingBox())!;
  expect(afterDoubleClick.x).toBeCloseTo(beforeDoubleClick.x, 0);
  expect(afterDoubleClick.y).toBeCloseTo(beforeDoubleClick.y, 0);
  await expectUnchanged(page, before);

  // Resuming and pausing again between two banner refreshes (100 ms) leaves
  // the label armed, but the match has moved on: the click arms afresh.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.paused = false;
    window.__BAC__!.advance(1);
    view.paused = true;
  });
  const advanced = (await currentMatch(page)).contents;
  await restart(page).click();
  await expectArmed(page);
  await expectUnchanged(page, advanced);

  // Resuming hides the banner, which resets the button even with no pointer
  // press or focus change: armed without focus (as in browsers that do not
  // focus a clicked button), then the match is resumed directly.
  await focusBody(page);
  await restart(page).dispatchEvent("click");
  await expectArmed(page);
  expect(await focusedTag(page)).toBe("BODY");
  await setPaused(page, false);
  await expect(banner(page)).toBeHidden();
  await setPaused(page, true);
  await expect(banner(page)).toBeVisible();
  await expectDisarmed(page);

  // Space on the armed, focused button is the banner's resume key: it resumes
  // the same match instead of confirming.
  await restart(page).click();
  await expectArmed(page);
  await restart(page).focus();
  await page.keyboard.press("Space");
  await expect(banner(page)).toBeHidden();
  expect((await viewFlags(page)).paused).toBe(false);
  expect((await currentMatch(page)).same).toBe(true);
  await pauseFromButton(page);
  await expectDisarmed(page);
  expect(errors).toEqual([]);
});

test("one held or repeated key press never both arms and confirms", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await countClicks(page, ["restart-match"]);
  const before = await markMatch(page);

  // Held Space activates once, on release: armed only.
  await restart(page).focus();
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expectArmed(page);
  await expectUnchanged(page, before);
  await page.keyboard.press("Escape");
  await expectDisarmed(page);

  // Space activation with more keys in the same frame: Phaser later replays
  // the queued Space keydown while the button is still focused and visible.
  // Synthetic events do not activate, so the click stands in for the browser.
  await page.evaluate(() => {
    const send = (
      target: EventTarget,
      type: string,
      key: string,
      code: string,
      keyCode: number,
    ) => {
      const event = new KeyboardEvent(type, {
        key,
        code,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, "keyCode", { get: () => keyCode });
      Object.defineProperty(event, "which", { get: () => keyCode });
      target.dispatchEvent(event);
    };
    const control = document.getElementById("restart-match")!;
    control.focus();
    send(control, "keydown", " ", "Space", 32);
    send(control, "keyup", " ", "Space", 32);
    control.click();
    send(control, "keydown", "q", "KeyQ", 81);
    send(control, "keyup", "q", "KeyQ", 81);
  });
  // Phaser handles its key queue in its frame update, so the replay has run
  // once a few frames have been drawn, however slow the machine.
  await nextFrames(page, 3);
  await expectArmed(page);
  expect((await viewFlags(page)).paused).toBe(true);
  await expectUnchanged(page, before);
  await page.keyboard.press("Escape");
  await expectDisarmed(page);

  // Held Enter: Chromium activates a button on every repeated keydown.
  await restart(page).focus();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expectArmed(page);
  await expectUnchanged(page, before);

  // A new, deliberate Enter restarts exactly once.
  await page.keyboard.press("Enter");
  await expectRestarted(page);
  // Space activations: 1 (held) + 1 (scripted click); Enter: 1 + 1.
  expect(await clickCounts(page)).toEqual({ "restart-match": 4 });
  expect(errors).toEqual([]);
});

test("Restart Nuke stays hidden until Restart skirmish is armed (skirmish)", async ({
  page,
}) => {
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await expect(nuke(page)).toBeHidden();
  await restart(page).click();
  await expectArmed(page);
  await expect(nuke(page)).toBeVisible();
  await expect(nuke(page)).toHaveText("Restart Nuke");
  await page.keyboard.press("Escape");
  await expectDisarmed(page);
  await expect(nuke(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test("confirmed restart paints a visible white flash overlay", async ({
  page,
}, info) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await markMatch(page);
  await restart(page).click();
  await expectArmed(page);

  // Arm the raw compositor capture before the native confirmation. Awaiting a
  // click and only then taking a screenshot can miss this short-lived effect.
  const cdp = await page.context().newCDPSession(page);
  let capture: Promise<void> | undefined;
  await page.exposeFunction("captureRestartFlash", () => {
    capture ??= cdp
      .send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
        captureBeyondViewport: false,
      })
      .then((image) =>
        writeFile(
          info.outputPath("restart-flash-opacity-visible.png"),
          Buffer.from(image.data, "base64"),
        ),
      );
    return capture;
  });
  await page.evaluate(() => {
    const flash = document.getElementById("restart-flash")!;
    const samples: { active: boolean; opacity: number }[] = [];
    const observed = window as unknown as {
      __restartFlashSamples: typeof samples;
      captureRestartFlash: () => Promise<void>;
    };
    observed.__restartFlashSamples = samples;
    let running = false;
    let requested = false;
    const sample = () => {
      const style = getComputedStyle(flash);
      const active =
        !flash.classList.contains("restart-flash--hidden") &&
        style.display !== "none";
      const opacity = Number(style.opacity);
      samples.push({ active, opacity });
      if (active && opacity > 0.1 && !requested) {
        requested = true;
        void observed.captureRestartFlash();
      }
      if (active) requestAnimationFrame(sample);
      else running = false;
    };
    new MutationObserver(() => {
      if (!running && !flash.classList.contains("restart-flash--hidden")) {
        running = true;
        requestAnimationFrame(sample);
      }
    }).observe(flash, { attributes: true });
  });

  try {
    await page.getByRole("button", { name: "Confirm restart" }).click();
    // Inspect recorded native opacity; never freeze or restyle the effect.
    await page.waitForFunction(
      () =>
        (
          window as unknown as {
            __restartFlashSamples: { active: boolean; opacity: number }[];
          }
        ).__restartFlashSamples.some(
          (sample) => sample.active && sample.opacity > 0.1,
        ),
      undefined,
      { timeout: 10_000 },
    );
    expect(capture).toBeDefined();
    await capture;
    await expectRestarted(page);
    const samples = await page.evaluate(
      () =>
        (window as unknown as { __restartFlashSamples: unknown })
          .__restartFlashSamples,
    );
    await info.attach("native-restart-flash-opacity", {
      body: JSON.stringify(samples, null, 2),
      contentType: "application/json",
    });
    expect(errors).toEqual([]);
  } finally {
    await cdp.detach();
  }
});

test("armed Restart Nuke shows the falling sprite during the effect", async ({
  page,
}, info) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET + 8000);
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await markMatch(page);
  await restart(page).click();
  await expectArmed(page);
  await nuke(page).click();
  await page.waitForFunction(
    () => {
      const warhead = document.getElementById("restart-nuke-warhead");
      return (
        warhead !== null &&
        !warhead.hidden &&
        warhead.getAnimations().some((animation) => {
          const progress = animation.effect?.getComputedTiming().progress;
          return typeof progress === "number" && progress > 0.05;
        })
      );
    },
    { timeout: 10_000 },
  );
  await page.screenshot({
    path: info.outputPath("restart-nuke-fall-visible.png"),
  });
  await expectRestarted(page);
  expect(errors).toEqual([]);
});

test("Tab from armed Confirm restart reaches Restart Nuke without disarming", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET + 8000);
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await markMatch(page);
  await restart(page).click();
  await expectArmed(page);
  await expect(nuke(page)).toBeVisible();
  await restart(page).focus();
  await page.keyboard.press("Tab");
  await expect(nuke(page)).toBeFocused();
  await expectArmed(page);
  await nuke(page).press("Enter");
  await expectRestarted(page);
  expect(errors).toEqual([]);
});

test("armed tutorial pause does not offer Restart Nuke, Lava or Tsunami", async ({
  page,
}) => {
  await page.goto("/");
  await clickMenuUtility(page, "help", "start-tutorial");
  await page.keyboard.press("Space");
  await expect(banner(page)).toBeVisible();
  await restart(page).click();
  await expectArmed(page);
  await expect(nuke(page)).toBeHidden();
  await expect(lava(page)).toBeHidden();
  await expect(tsunami(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expectDisarmed(page);
});

test("Restart Lava appears under Save when armed (skirmish)", async ({
  page,
}) => {
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await expect(lava(page)).toBeHidden();
  await restart(page).click();
  await expectArmed(page);
  await expect(lava(page)).toBeVisible();
  await expect(lava(page)).toHaveText("Restart Lava");
  expect(errors).toEqual([]);
});

test("armed Restart Lava spreads from center during the effect", async ({
  page,
}, info) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET + 8000);
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await markMatch(page);
  await restart(page).click();
  await expectArmed(page);
  await lava(page).click();
  await page.waitForFunction(
    () => {
      const spread = document.getElementById("restart-lava-spread");
      if (!spread) return false;
      const layer = document.getElementById("restart-lava-layer");
      if (!layer || layer.classList.contains("restart-lava--hidden"))
        return false;
      return spread.getAnimations().some((animation) => {
        const progress = animation.effect?.getComputedTiming().progress;
        return typeof progress === "number" && progress > 0.12;
      });
    },
    { timeout: 12_000 },
  );
  await page.screenshot({
    path: info.outputPath("restart-lava-spread-visible.png"),
  });
  await expectRestarted(page);
  expect(errors).toEqual([]);
});

test("Restart Tsunami appears in the right column when armed (skirmish)", async ({
  page,
}) => {
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await expect(tsunami(page)).toBeHidden();
  await restart(page).click();
  await expectArmed(page);
  await expect(tsunami(page)).toBeVisible();
  await expect(tsunami(page)).toHaveText("Restart Tsunami");
  expect(errors).toEqual([]);
});

test("armed Restart Tsunami runs the crest sweep over the map", async ({
  page,
}, info) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET + 8000);
  const errors = await startMatch(page);
  await pauseFromButton(page);
  await markMatch(page);
  await restart(page).click();
  await expectArmed(page);
  await tsunami(page).click();
  await page.waitForFunction(
    () => {
      const spreadClip = document.getElementById("restart-tsunami-clip");
      if (!spreadClip) return false;
      const layer = document.getElementById("restart-tsunami-layer");
      if (!layer || layer.classList.contains("restart-tsunami--hidden"))
        return false;
      return spreadClip.getAnimations().some((animation) => {
        const progress = animation.effect?.getComputedTiming().progress;
        return typeof progress === "number" && progress > 0.12;
      });
    },
    { timeout: 12_000 },
  );
  await page.screenshot({
    path: info.outputPath("restart-tsunami-sweep-visible.png"),
  });
  await expectRestarted(page);
  expect(errors).toEqual([]);
});
