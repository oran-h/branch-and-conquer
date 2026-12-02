import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { MUSIC_TRACK } from "../../apps/web/src/soundscape/music-track";
import { productionJourney } from "../../scripts/maintainer/production-journey.mjs";

test("the built game renders and accepts native selection, orders and production", async ({
  page,
  request,
}, info) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  await page.addInitScript(() => {
    Object.assign(window, { recordedMusicStarted: false });
    const create = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this),
        start = node.start.bind(node);
      node.start = (when = 0, offset = 0, duration?) => {
        if (node.buffer && node.buffer.duration > 10 && node.loop)
          (
            window as unknown as { recordedMusicStarted: boolean }
          ).recordedMusicStarted = true;
        if (duration === undefined) start(when, offset);
        else start(when, offset, duration);
      };
      return node;
    };
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await request.get("/build-info.json", { timeout: 60000 });
  expect(response.ok()).toBe(true);
  const build = await response.json();
  const musicAsset = await request.get("/" + MUSIC_TRACK.path);
  expect(musicAsset.ok()).toBe(true);
  expect(
    createHash("sha256")
      .update(await musicAsset.body())
      .digest("hex"),
  ).toBe(MUSIC_TRACK.sha256);
  const musicLicense = await request.get("/licenses/the-final-battle-CC0.txt");
  expect(musicLicense.ok()).toBe(true);
  expect(await musicLicense.text()).toContain("The Final Battle by skrjablin");
  expect(build.revision).toMatch(/^[a-f0-9]{40}$/);
  if (process.env.BAC_EXPECTED_REVISION)
    expect(build.revision).toBe(process.env.BAC_EXPECTED_REVISION);
  await page.goto("/");
  await productionJourney(page);
  // The shared journey ends paused. Loading may legitimately finish after
  // that pause, so resume through the real control before checking playback.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { recordedMusicStarted: boolean })
            .recordedMusicStarted,
      ),
    )
    .toBe(true);
  await page.screenshot({ path: info.outputPath("production-controls.png") });
  expect(errors).toEqual([]);
});
