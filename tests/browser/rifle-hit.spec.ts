import { expect, test, type Page } from "@playwright/test";
import { tileCenter } from "../../packages/content/src";
import { createGame, spawnEntity } from "../../packages/simulation/src";

async function drawn(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const module = "/src/game/create-renderer.ts";
    const { battle } = await import(/* @vite-ignore */ module);
    await new Promise<void>((resolve) =>
      battle.sys.game.events.once("postrender", resolve),
    );
  });
}

type Clip = { x: number; y: number; width: number; height: number };

async function changedPixels(
  page: Page,
  withEffects: Buffer,
  withoutEffects: Buffer,
  clips: Clip[],
): Promise<number[]> {
  return page.evaluate(
    async ({ frames, clips }) => {
      async function read(png: string) {
        const blob = await (await fetch("data:image/png;base64," + png)).blob();
        const image = await createImageBitmap(blob);
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(image, 0, 0);
        image.close();
        return ctx;
      }
      const [withEffects, withoutEffects] = await Promise.all(frames.map(read));
      return clips.map(({ x, y, width, height }) => {
        const p = withEffects!.getImageData(x, y, width, height).data;
        const q = withoutEffects!.getImageData(x, y, width, height).data;
        let changed = 0;
        for (let i = 0; i < p.length; i += 4)
          if (
            Math.abs(p[i]! - q[i]!) +
              Math.abs(p[i + 1]! - q[i + 1]!) +
              Math.abs(p[i + 2]! - q[i + 2]!) >
            30
          )
            changed++;
        return changed;
      });
    },
    {
      frames: [
        withEffects.toString("base64"),
        withoutEffects.toString("base64"),
      ],
      clips,
    },
  );
}

for (const motion of ["no-preference", "reduce"] as const) {
  test(
    "the first damaged frame visibly marks all three targets with " +
      motion +
      " motion",
    async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: motion });
      await page.goto("/");
      await page.getByRole("button", { name: "Start skirmish" }).click();
      await page.waitForFunction(() => window.__BAC__?.viewDrawn());
      // Freeze the clock for comparison but keep the active battlefield visible.
      await page.addStyleTag({
        content: "#paused-banner { visibility: hidden }",
      });

      const state = createGame();
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const targets = (["soldier", "tank", "shielded-sentinel"] as const).map(
        (kind, i) => {
          const shooter = spawnEntity(
            state,
            "soldier",
            0,
            tileCenter(11, 11 + i * 2),
          );
          const target = spawnEntity(
            state,
            kind,
            1,
            tileCenter(13, 11 + i * 2),
          );
          shooter.order = { type: "attack", targetId: target.id };
          target.weapon!.nextAttack = 1000;
          return target;
        },
      );
      await page.evaluate(async (state) => {
        const session = "/src/game/session.ts",
          renderer = "/src/game/create-renderer.ts";
        const { view } = await import(/* @vite-ignore */ session);
        const { battle } = await import(/* @vite-ignore */ renderer);
        view.state = state;
        view.paused = true;
        view.selected = [];
        battle.cameras.main.setZoom(1.6).centerOn(13.5 * 40, 13.5 * 40);
      }, state);
      await drawn(page);
      await page.evaluate(() => window.__BAC__!.advance(1));
      await drawn(page);
      const snapshot = await page.evaluate(
        () => window.__BAC__!.snapshot().state,
      );
      expect(snapshot.events.filter((e) => e.type === "shot")).toHaveLength(3);
      expect(
        targets.map(
          (t) => snapshot.entities.find((e) => e.id === t.id)?.health,
        ),
      ).toEqual([97, 443, 110]);
      expect(
        snapshot.entities.find((e) => e.id === targets[2]!.id)?.shield,
      ).toBe(87);
      const offset = await page.evaluate(async (id) => {
        const renderer = "/src/game/create-renderer.ts";
        const { battle } = await import(/* @vite-ignore */ renderer);
        const target = window
          .__BAC__!.snapshot()
          .state.entities.find((e) => e.id === id)!;
        const soldier = battle.children.list.find(
          (child: { texture?: { key: string } }) =>
            child.texture?.key === "soldier-3d-1",
        );
        return soldier.x - target.x * 0.04;
      }, targets[0]!.id);
      if (motion === "reduce") expect(offset).toBe(0);
      else expect(offset).toBeGreaterThan(1);
      const clips = await page.evaluate(
        (ids) =>
          ids.map((id) => {
            const pos = window.__BAC__!.screenPoint(id)!;
            return {
              x: Math.round(pos.x - 47),
              y: Math.round(pos.y - 46),
              width: 94,
              height: 84,
            };
          }),
        targets.map((target) => target.id),
      );
      const withEffects = await page.screenshot({ scale: "css" });
      await info.attach("first-damage-frame", {
        body: withEffects,
        contentType: "image/png",
      });
      await page.evaluate(async () => {
        const session = "/src/game/session.ts";
        const { view } = await import(/* @vite-ignore */ session);
        view.state.events = [];
      });
      await drawn(page);
      const withoutEffects = await page.screenshot({ scale: "css" });
      const pixels = await changedPixels(
        page,
        withEffects,
        withoutEffects,
        clips,
      );
      for (const [i, target] of targets.entries())
        expect(pixels[i], target.kind).toBeGreaterThan(10);
    },
  );
}
