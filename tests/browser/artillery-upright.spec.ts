import { expect, test } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";
import { exploreBattlefield } from "./fog";

/**
 * Artillery artwork is a side view (tracks at the bottom, cannon raised to
 * the right). Rotating it by its facing turns it upside down whenever it
 * faces west, which is how every Red Artillery leaves its headquarters.
 * This samples the Phaser image actually drawn for one Artillery per team
 * while its facing sweeps all eight compass directions, including a turn
 * back east after facing west on the same sprite, and due north or south
 * after each side (it keeps the side it showed).
 */
test("Artillery stays upright on both teams and faces its heading", async ({
  page,
}) => {
  // A deadline, not a wait. It waits only on drawn frames, never a fixed
  // time. Pinned to one CPU with Chrome's 4x CPU throttling, the slowest run
  // took 38 s (24 s of it loading and starting the match), too close to the
  // default 60 s for slower machines.
  test.setTimeout(120000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  // Red's Artillery must be drawn, not hidden by fog (see fog.ts).
  await exploreBattlefield(page);

  const samples = await page.evaluate(async (worldToScreen) => {
    const scenePath = "/src/game/create-renderer.ts";
    const sessionPath = "/src/game/session.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ scenePath
    );
    const { view }: typeof Session = await import(
      /* @vite-ignore */ sessionPath
    );
    const s = view.state;
    const drawn = () =>
      new Promise<void>((resolve) =>
        battle.sys.game.events.once("postrender", resolve),
      );

    // One Artillery per team, built like spawnEntity (same starting facing:
    // east for Blue, west for Red), on fixed tiles. The match stays paused,
    // so only the facings set below change; no rule runs.
    const artillery = ([0, 1] as const).map((owner, index) => {
      const template = s.entities.find(
        (e) => e.owner === owner && e.kind === "soldier",
      )!;
      const entity = {
        ...structuredClone(template),
        id: s.nextId++,
        kind: "artillery" as const,
        order: { type: "idle" as const },
        movement: { path: [], pathGoal: "", blockedTicks: 0 },
        waypoints: [],
        x: (20 + index * 6) * 1000 + 500,
        y: 20 * 1000 + 500,
        facing: owner === 0 ? 0 : Math.PI,
      };
      s.entities.push(entity);
      return entity;
    });

    const image = (owner: 0 | 1, x: number, y: number) => {
      const found = battle.children.list.find((object) => {
        const candidate = object as Phaser.GameObjects.Image;
        return (
          candidate.texture?.key === `artillery-${owner}` &&
          Math.abs(candidate.x - x * worldToScreen) < 0.01 &&
          Math.abs(candidate.y - y * worldToScreen) < 0.01
        );
      }) as Phaser.GameObjects.Image | undefined;
      if (!found) throw Error(`Artillery ${owner} not drawn at ${x}, ${y}`);
      return found;
    };

    // Screen direction of the artwork's "up" (tracks to cannon) and "forward"
    // (the raised cannon's side) after rotation, flips and negative scales.
    const pose = (sprite: Phaser.GameObjects.Image) => {
      const flipX = sprite.flipX !== sprite.scaleX < 0 ? -1 : 1,
        flipY = sprite.flipY !== sprite.scaleY < 0 ? -1 : 1;
      return {
        // 1 = upright, -1 = upside down; cos of the tilt from vertical.
        upright: flipY * Math.cos(sprite.rotation),
        // Sign of the horizontal screen direction the cannon points to.
        forward: Math.sign(flipX * Math.cos(sprite.rotation)),
      };
    };

    const headings = [
      ["spawn", null],
      ["east", 0],
      ["south-east", Math.PI / 4],
      ["south-west", (3 * Math.PI) / 4],
      ["west", Math.PI],
      ["north after west", -Math.PI / 2],
      ["north-west", (-3 * Math.PI) / 4],
      ["north-east", -Math.PI / 4],
      ["south after east", Math.PI / 2],
      ["north", -Math.PI / 2],
      ["east again", 0],
    ] as const;
    // Due north or south has no horizontal heading: the sprite keeps the
    // side it last showed instead of flipping (orientation.ts's dead zone).
    const lastSide = new Map<number, number>();
    const result = [];
    for (const [name, facing] of headings) {
      for (const unit of artillery) if (facing !== null) unit.facing = facing;
      await drawn();
      await drawn();
      for (const unit of artillery) {
        const drawnPose = pose(image(unit.owner as 0 | 1, unit.x, unit.y));
        const east = Math.cos(unit.facing);
        if (Math.abs(east) >= 0.1) lastSide.set(unit.id, Math.sign(east));
        result.push({
          owner: unit.owner,
          heading: name,
          upright: Number(drawnPose.upright.toFixed(3)),
          forward: drawnPose.forward,
          expectedForward: lastSide.get(unit.id),
        });
      }
    }
    return result;
  }, WORLD_TO_SCREEN);

  for (const sample of samples) {
    const label = `owner ${sample.owner} facing ${sample.heading}`;
    // Upright to within about 11 degrees: the side view is never tilted far.
    expect(sample.upright, label).toBeGreaterThan(0.98);
    expect(sample.forward, label).toBe(sample.expectedForward);
  }
});
