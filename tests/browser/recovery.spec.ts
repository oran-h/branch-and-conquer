import { expect, test, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { openGame, TWO_RESTART_BUDGET } from "./keyboard-match";

const KEY = "bac-recovery";
const stored = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), KEY);

async function startPaused(page: Page) {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 0);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
}

/** Advance to the cadence boundary, not a real-time minute-long wait. Only
 * timing is staged: the real poll, serializer, validation and storage run. */
async function checkpoint(page: Page) {
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.tick += 1200;
    view.paused = false;
  });
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.getByRole("button", { name: /^Pause/ }).click();
}

test("automatic recovery survives reload, resumes paused, retains manual slots, and can be dismissed", async ({
  page,
}, info) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await startPaused(page);
  await checkpoint(page);
  const saved = (await stored(page))!;
  // Bounded measurement, not a timing assertion tied to this machine. Use
  // real localStorage and the complete serialize/validate/trial-step/write
  // path, with independent staged states so live gameplay is untouched.
  const timings = await page.evaluate(
    async (enginePath) => {
      const recoveryPath = "/src/recovery/checkpoint.ts";
      const { createGame, spawnEntity, walkable, step } = await import(
        /* @vite-ignore */ enginePath
      );
      const { RecoveryCheckpoint, RECOVERY_INTERVAL } = await import(
        /* @vite-ignore */ recoveryPath
      );
      const key = "bac-recovery-measurement";
      const results = [];
      try {
        for (const count of [0, 112]) {
          const state = createGame(42);
          // Isolated full-army workload on legal, separated tiles near each
          // base; it is a staged stress sample, not a played balance claim.
          for (const owner of [0, 1]) {
            let added = 0;
            for (let y = 2; y < state.map.height - 2 && added < count / 2; y++)
              for (let x = 3; x < 20 && added < count / 2; x++) {
                const tx = owner === 0 ? x : state.map.width - 1 - x;
                if (!walkable(state, tx, y)) continue;
                const point = { x: tx * 1000 + 500, y: y * 1000 + 500 };
                if (
                  state.entities.some(
                    (e: { x: number; y: number }) =>
                      Math.hypot(e.x - point.x, e.y - point.y) < 2000,
                  )
                )
                  continue;
                spawnEntity(
                  state,
                  added % 3 === 0 ? "tank" : "soldier",
                  owner,
                  point,
                );
                added++;
              }
          }
          step(state);
          const manager = new RecoveryCheckpoint({
            store: {
              getItem: () => localStorage.getItem(key),
              setItem: (_: string, text: string) =>
                localStorage.setItem(key, text),
              removeItem: () => localStorage.removeItem(key),
            },
            acquire: async () => () => {},
            confirmReplacement: async () => true,
            notify: (message: string) => {
              throw new Error(message);
            },
          });
          await manager.begin(state);
          const samples = [];
          for (let i = 0; i < 6; i++) {
            state.tick += RECOVERY_INTERVAL;
            manager.update(state, true);
            samples.push(manager.lastWriteMs);
          }
          results.push({
            entities: state.entities.length,
            chars: localStorage.getItem(key)!.length,
            samplesMs: samples,
          });
          manager.leave();
          localStorage.removeItem(key);
        }
      } finally {
        localStorage.removeItem(key);
      }
      return results;
    },
    encodeURI(
      `/@fs/${process.cwd().replaceAll("\\", "/")}/packages/simulation/src/index.ts`,
    ),
  );
  const timingPath = info.outputPath("checkpoint-cost.json");
  await writeFile(timingPath, JSON.stringify(timings, null, 2));
  await info.attach("checkpoint-cost.json", {
    path: timingPath,
    contentType: "application/json",
  });
  // Fill both manual slots with valid saves, so the recovery/menu coexistence
  // and manual-byte isolation are exercised rather than only an empty menu.
  await page.evaluate((text) => {
    const entry = JSON.parse(text);
    localStorage.setItem("bac-saved-game", entry.save);
    localStorage.setItem("bac-saved-game-2", entry.save);
  }, saved);
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  const recover = page.getByRole("button", { name: "Recover previous match" });
  await expect(recover).toBeEnabled();
  await expect(page.locator("#recovery-summary")).toContainText(
    "Verdant Divide",
  );
  const overlay = page.locator("#start-screen");
  await expect(page.locator("#open-replay")).toBeEnabled();
  await page.locator("#replay-file-input").setInputFiles({
    name: "invalid.bacreplay",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(page.locator("#replay-file-note")).not.toBeEmpty();
  expect(await stored(page)).toBe(saved);
  expect(
    await overlay.evaluate((el) => el.scrollHeight <= el.clientHeight),
  ).toBe(true);
  await expect(recover).toBeInViewport();
  await expect(page.locator("#start")).toBeInViewport();
  await page.screenshot({ path: info.outputPath("recovery-menu.png") });
  await recover.click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expect(overlay).toBeHidden();
  const actual = await page.evaluate(() => window.__BAC__!.snapshot().state);
  const savedEnvelope = JSON.parse(JSON.parse(saved).save);
  expect(actual).toEqual(JSON.parse(savedEnvelope.snapshot));
  const tick = actual.tick;
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.waitForFunction(
    (previous) => window.__BAC__!.snapshot().state.tick > previous,
    tick,
  );
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.locator("#pause-menu").click();
  await page.locator("#leave-match-confirm").click();
  await expect(overlay).toBeVisible();
  expect(await stored(page)).toBe(saved); // Intentional exit keeps checkpoint.

  await page.evaluate((key) => {
    const entry = JSON.parse(localStorage.getItem(key)!);
    entry.save = JSON.stringify({
      ...JSON.parse(entry.save),
      rules: "different",
    });
    localStorage.setItem(key, JSON.stringify(entry));
  }, KEY);
  await recover.click();
  await expect(page.locator("#recovery-note")).toContainText(
    "different game rules",
  );
  await expect(overlay).toBeVisible();
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect.poll(() => stored(page)).toBeNull();
  const manual = await page.evaluate(() => [
    localStorage.getItem("bac-saved-game"),
    localStorage.getItem("bac-saved-game-2"),
  ]);
  expect(manual).toEqual([JSON.parse(saved).save, JSON.parse(saved).save]);
  expect(errors).toEqual([]);
});

test("a prior-revision recovery checkpoint is refused intact and the current revision recovers", async ({
  page,
}, info) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await startPaused(page);
  await checkpoint(page);
  const current = (await stored(page))!;
  const entry = JSON.parse(current);
  const envelope = JSON.parse(entry.save);
  expect(envelope.behaviorVersion).toBe(3);
  const previous = JSON.stringify({
    ...entry,
    save: JSON.stringify({ ...envelope, behaviorVersion: 2 }),
  });
  const put = (value: string) =>
    page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key: KEY,
      value,
    });
  await put(previous);
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  const recover = page.getByRole("button", { name: "Recover previous match" });
  await recover.click();
  await expect(page.locator("#recovery-note")).toContainText(
    "different version of the game engine",
  );
  await expect(page.locator("#start-screen")).toBeVisible();
  expect(await stored(page)).toBe(previous);
  await page.screenshot({
    path: info.outputPath("recovery-version-refused.png"),
  });

  await put(current);
  await recover.click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state)).toEqual(
    JSON.parse(envelope.snapshot),
  );
  expect(errors).toEqual([]);
});

test("another tab cannot overwrite a live owner and can take over after it closes", async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Cross-tab ownership is viewport independent; the menu journey covers both sizes.",
  );
  test.setTimeout(TWO_RESTART_BUDGET);
  await openGame(page);
  await startPaused(page);
  await checkpoint(page);
  const original = (await stored(page))!;
  const second = await context.newPage();
  const errors = await openGame(second);
  await startPaused(second);
  await expect(second.locator("#enable-recovery")).toBeVisible();
  expect(await stored(second)).toBe(original);
  await page.close(); // Real browser lock disposal, no fake lease expiry.
  await second.locator("#enable-recovery").click();
  const dialog = second.locator("#replace-recovery-dialog");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Keep previous checkpoint" })
    .click();
  expect(await stored(second)).toBe(original);
  await second.locator("#enable-recovery").click();
  await dialog
    .getByRole("button", { name: "Enable recovery for this match" })
    .click();
  await expect(second.locator("#enable-recovery")).toBeHidden();
  await second.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.tick += 1200;
    view.paused = false;
  });
  await expect.poll(() => stored(second)).not.toBe(original);
  expect(errors).toEqual([]);
});
