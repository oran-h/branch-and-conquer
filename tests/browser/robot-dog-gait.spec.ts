import { expect, test } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";
import { DEFINITIONS } from "../../packages/content/src";

for (const reduced of [false, true]) {
  test(`a trained dog's feet follow its movement with reduced motion ${reduced ? "on" : "off"}`, async ({
    page,
  }) => {
    await page.emulateMedia({
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.getByRole("button", { name: "Support & Economy" }).click();
    await page.locator("#produce-robot-dog").click();
    await page.getByRole("button", { name: /^Pause/ }).click();
    const sample = await page.evaluate(async (buildTicks) => {
      const modules = performance.getEntriesByType("resource").reverse();
      const loaded = (path: string) =>
        modules.find((entry) => new URL(entry.name).pathname.endsWith(path))!
          .name;
      const scenePath = loaded("/src/game/create-renderer.ts");
      const sessionPath = loaded("/src/game/session.ts");
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ scenePath
      );
      const { view, issue }: typeof Session = await import(
        /* @vite-ignore */ sessionPath
      );
      const draw = () =>
        new Promise<void>((done) =>
          battle.sys.game.events.once("postrender", done),
        );
      const step = async (ticks: number) => {
        window.__BAC__!.advance(ticks);
        await draw();
      };
      await step(buildTicks + 2);
      const { state } = view;
      const dog = state.entities.find(
        (e) => e.kind === "robot-dog" && e.owner === 0,
      )!;
      const image = battle.children.list.find(
        (o) => (o as Phaser.GameObjects.Image).texture?.key === "robot-dog-0",
      ) as Phaser.GameObjects.Image;
      const frame = () => Number(image.frame.name);

      // A quiet open lane keeps the movement sample independent of other units.
      for (let column = 8; column <= 13; column++)
        state.map.terrain[32 * state.map.width + column] = 0;
      dog.x = 12500;
      dog.y = 32500;
      await step(1);
      view.paused = false;
      const moving = issue({
        type: "move",
        entityIds: [dog.id],
        destination: { x: 8500, y: 32500 },
      });
      view.paused = true;
      const frames = [];
      for (let i = 0; i < 7; i++) {
        await step(1);
        frames.push(frame());
      }
      const west = image.flipX;
      const x = dog.x;
      await draw();
      const paused = frame();
      view.paused = false;
      const stopped = issue({ type: "stop", entityIds: [dog.id] });
      view.paused = true;
      await step(2);
      const idle = frame();
      await step(3);
      const later = frame();
      const headings = [];
      for (const facing of [0, -Math.PI / 2, Math.PI / 2]) {
        dog.facing = facing;
        await draw();
        headings.push({ flipped: image.flipX, tilt: image.rotation });
      }
      return {
        moving,
        stopped,
        frames,
        paused,
        idle,
        later,
        west,
        x,
        headings,
      };
    }, DEFINITIONS["robot-dog"].buildTicks);
    expect(sample.moving).toBeTruthy();
    expect(sample.stopped).toBeTruthy();
    expect(sample.x).toBeLessThan(12500);
    expect(sample.west).toBe(true);
    expect(sample.headings[0]).toEqual({ flipped: false, tilt: 0 });
    expect(sample.headings[1]!.tilt).toBeLessThan(0);
    expect(sample.headings[2]!.tilt).toBeGreaterThan(0);
    expect(sample.paused).toBe(sample.frames.at(-1));
    expect([sample.idle, sample.later]).toEqual([0, 0]);
    if (reduced) expect(new Set(sample.frames)).toEqual(new Set([0]));
    else {
      expect(new Set(sample.frames).size).toBeGreaterThan(3);
      expect(sample.frames.every((pose) => pose > 0)).toBe(true);
    }
  });
}
