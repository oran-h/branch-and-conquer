import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type * as Session from "../../apps/web/src/game/session";
import { closeAdvancedSetup, openAdvancedSetup } from "./menu-helpers";

// Live sight (#358), chosen on the main menu: the terrain is always drawn,
// blurred outside the player's current sight; enemies show only in sight,
// and enemy buildings seen before stay as faded, untargetable images where
// they were last seen. The permanent shroud (Classic, the default) is
// covered by fog-of-war.spec.ts and fog-presentation.spec.ts.

test.describe.configure({ timeout: 240_000 });

const session = "/src/game/session.ts";
const scene = "/src/game/create-renderer.ts";

type Renderer = {
  entities: { spriteFor(id: number): unknown };
  remembered: { drawn(): number[] };
};

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot());

/** The fog texture's opacity at the centre of a tile, 0 to 255. */
const fogAlpha = (page: Page, tileX: number, tileY: number) =>
  page.evaluate(
    async ({ path, tileX, tileY }) => {
      const { battle } = await import(/* @vite-ignore */ path);
      const texture = (
        battle as unknown as {
          textures: {
            get(key: string): { getContext(): CanvasRenderingContext2D };
          };
        }
      ).textures.get("shroud-fog");
      const n = 10;
      return texture
        .getContext()
        .getImageData(tileX * n + n / 2, tileY * n + n / 2, 1, 1).data[3];
    },
    { path: scene, tileX, tileY },
  );

const renderer = (page: Page) =>
  page.evaluate(
    async ({ path }) => {
      const { battle } = await import(/* @vite-ignore */ path);
      const r = (battle as unknown as { battlefieldRenderer: Renderer })
        .battlefieldRenderer;
      const enemies = window
        .__BAC__!.snapshot()
        .state.entities.filter((e) => e.owner === 1)
        .map((e) => e.id);
      return {
        drawnEnemies: enemies.filter((id) => !!r.entities.spriteFor(id)),
        remembered: r.remembered.drawn(),
      };
    },
    { path: scene },
  );

/** Staged: puts Blue's first Sentinel on a tile and runs two ticks. */
async function placeScout(page: Page, tileX: number, tileY: number) {
  await page.evaluate(
    async ({ path, tileX, tileY }) => {
      const { view } = await import(/* @vite-ignore */ path);
      const scout = (
        view as {
          state: {
            entities: { owner: number; kind: string; x: number; y: number }[];
          };
        }
      ).state.entities.find((e) => e.owner === 0 && e.kind === "soldier")!;
      scout.x = tileX * 1000 + 500;
      scout.y = tileY * 1000 + 500;
      window.__BAC__!.advance(2);
    },
    { path: session, tileX, tileY },
  );
  // Two frames, so the battlefield has drawn the new sight.
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

test.beforeEach(async ({ page }, info) => {
  await page.goto("/");
  await openAdvancedSetup(page);
  if (info.title.startsWith("the main menu")) return;
  await page
    .getByRole("group", { name: "Fog of war" })
    .getByRole("button", { name: "Live sight" })
    .click();
  await closeAdvancedSetup(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.locator("#pause").click();
});

test("blurs the battlefield outside current sight and keeps it clear in sight", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { state } = await snapshot(page);
  const home = state.entities.find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!;
  const away = state.entities.find(
    (e) => e.owner === 1 && e.kind === "headquarters",
  )!;
  const tile = (e: { x: number; y: number }) =>
    [Math.floor(e.x / 1000), Math.floor(e.y / 1000)] as const;
  // Clear over the home base, fully fogged over the enemy's.
  await expect.poll(() => fogAlpha(page, ...tile(home))).toBe(0);
  expect(await fogAlpha(page, ...tile(away))).toBe(255);
  // The fog is the terrain itself, blurred: water and grass far from any
  // unit still differ in colour, unlike the old uniform clouds.
  const colours = await page.evaluate(
    async ({ path }) => {
      const { battle } = await import(/* @vite-ignore */ path);
      const c = (
        battle as unknown as {
          textures: {
            get(key: string): { getContext(): CanvasRenderingContext2D };
          };
        }
      ).textures
        .get("shroud-fog")
        .getContext();
      const state = window.__BAC__!.snapshot().state;
      const { width, terrain } = state.map;
      const far = (kind: number) => {
        for (let i = 0; i < terrain.length; i++)
          if (terrain[i] === kind && state.visible[0][i] === 0) {
            const x = (i % width) * 10 + 5,
              y = Math.floor(i / width) * 10 + 5;
            return Array.from(c.getImageData(x, y, 1, 1).data);
          }
        return null;
      };
      return { grass: far(0), water: far(2) };
    },
    { path: scene },
  );
  expect(colours.grass![3]).toBeGreaterThan(200);
  expect(colours.water![3]).toBeGreaterThan(200);
  // Water is bluer than grass, even under the fog.
  expect(colours.water![2]! - colours.water![1]!).toBeGreaterThan(
    colours.grass![2]! - colours.grass![1]!,
  );
  expect(errors).toEqual([]);
});

test("hides enemies that leave sight and keeps their buildings as faded, untargetable memories", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { state } = await snapshot(page);
  const hq = state.entities.find(
    (e) => e.owner === 1 && e.kind === "headquarters",
  )!;
  const [hx, hy] = [Math.floor(hq.x / 1000), Math.floor(hq.y / 1000)];

  // A scout beside the Red base: Red's units and headquarters are drawn.
  await placeScout(page, hx - 5, hy + 2);
  let drawn = await renderer(page);
  expect(drawn.drawnEnemies).toContain(hq.id);
  expect(drawn.drawnEnemies.length).toBeGreaterThan(1);
  expect(drawn.remembered).toEqual([]);

  // The scout leaves: no Red unit is drawn, the headquarters only as a memory.
  await placeScout(page, 36, 30);
  drawn = await renderer(page);
  expect(drawn.drawnEnemies).toEqual([]);
  expect(drawn.remembered).toEqual([hq.id]);
  const seen = (await snapshot(page)).state;
  expect(seen.rememberedBuildings[0]).toEqual([
    { id: hq.id, kind: "headquarters", owner: 1, x: hq.x, y: hq.y },
  ]);

  // A right-click on the faded headquarters is not an attack order.
  const scout = seen.entities.find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!;
  await page.evaluate(
    async ({ path, id }) => {
      const { view } = await import(/* @vite-ignore */ path);
      (view as { selected: number[] }).selected = [id];
    },
    { path: session, id: scout.id },
  );
  await page.evaluate(
    async ({ path, x, y }) => {
      const { battle } = await import(/* @vite-ignore */ path);
      const camera = (
        battle as unknown as {
          cameras: { main: { centerOn(x: number, y: number): void } };
        }
      ).cameras.main;
      camera.centerOn(x * 0.04, y * 0.04);
    },
    { path: scene, x: hq.x, y: hq.y },
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const box = (await page.locator("#game canvas").boundingBox())!;
  // Orders need the match running, and the click must reach the game, not
  // the pause banner, which hides a frame after resuming.
  await page.locator("#pause").click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
    button: "right",
  });
  await expect
    .poll(
      async () =>
        (await snapshot(page)).state.entities.find((e) => e.id === scout.id)!
          .order.type,
    )
    .toBe("move");
  await page.locator("#pause").click();

  // Seen again: drawn for real, no longer a memory.
  await placeScout(page, hx - 5, hy + 2);
  drawn = await renderer(page);
  expect(drawn.drawnEnemies).toContain(hq.id);
  expect(drawn.remembered).toEqual([]);
  expect(errors).toEqual([]);
});

test("redraws the blurred terrain where a rock is cleared, even out of sight", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // A rock far from Blue's sight, its pixel in the fog's terrain copy.
  const rock = await page.evaluate(() => {
    const { map, visible } = window.__BAC__!.snapshot().state;
    for (let i = 0; i < map.terrain.length; i++)
      if (map.terrain[i] === 1 && visible[0][i] === 0)
        return { x: i % map.width, y: Math.floor(i / map.width) };
    return null;
  });
  expect(rock).not.toBeNull();
  const pixel = (x: number, y: number) =>
    page.evaluate(
      async ({ path, x, y }) => {
        const { battle } = await import(/* @vite-ignore */ path);
        return Array.from(
          (
            battle as unknown as {
              textures: {
                get(key: string): { getContext(): CanvasRenderingContext2D };
              };
            }
          ).textures
            .get("shroud-fog")
            .getContext()
            .getImageData(x * 10 + 5, y * 10 + 5, 1, 1).data,
        );
      },
      { path: scene, x, y },
    );
  const before = await pixel(rock!.x, rock!.y);
  // Staged: the rock is cleared, as a Bulldozer would, and a tick runs.
  await page.evaluate(
    async ({ path, x, y }) => {
      const { view } = await import(/* @vite-ignore */ path);
      const map = (
        view as { state: { map: { width: number; terrain: number[] } } }
      ).state.map;
      map.terrain[y * map.width + x] = 0;
      window.__BAC__!.advance(1);
    },
    { path: session, ...rock! },
  );
  await expect.poll(() => pixel(rock!.x, rock!.y)).not.toEqual(before);
  // Still fog there: the ground is only redrawn, not revealed.
  expect((await pixel(rock!.x, rock!.y))[3]).toBe(255);
  expect(errors).toEqual([]);
});

test("shows the terrain on the minimap everywhere, washed out of sight", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pixels = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
    const c = canvas.getContext("2d")!;
    const state = window.__BAC__!.snapshot().state;
    const { width, terrain } = state.map;
    const far = (kind: number) => {
      for (let i = 0; i < terrain.length; i++)
        if (terrain[i] === kind && state.visible[0][i] === 0)
          return Array.from(
            c.getImageData(
              (i % width) * 4 + 2,
              Math.floor(i / width) * 4 + 2,
              1,
              1,
            ).data,
          );
      return null;
    };
    return { grass: far(0), water: far(2) };
  });
  // Out of sight, grass and water still look different.
  expect(pixels.grass).not.toEqual(pixels.water);
  expect(pixels.water![2]! - pixels.water![1]!).toBeGreaterThan(
    pixels.grass![2]! - pixels.grass![1]!,
  );
  expect(errors).toEqual([]);
});

/**
 * The running match's sight rule and the state that depends on it, and
 * whether the match survives a save round trip (serialize, then restore)
 * under the same rule.
 */
const sightRule = (page: Page) =>
  page.evaluate(
    async ({ session, simulation }) => {
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      const { serialize, restore } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const state = view.state;
      const tiles = state.map.width * state.map.height;
      let restored: boolean | string;
      try {
        restored = restore(serialize(state)).liveSight === true;
      } catch (e) {
        restored = (e as Error).message;
      }
      return {
        live: state.liveSight === true,
        territoryMemory:
          state.rememberedTerritory?.map((list) => list.length === tiles) ??
          null,
        restored,
      };
    },
    {
      session,
      simulation: `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`,
    },
  );

test("the main menu offers Classic fog (the default) or live sight, kept across Play again and the main menu", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const group = page.getByRole("group", { name: "Fog of war" });
  const classic = group.getByRole("button", { name: "Classic" }),
    live = group.getByRole("button", { name: "Live sight" });
  await expect(classic).toHaveAttribute("aria-pressed", "true");
  await expect(live).toHaveAttribute("aria-pressed", "false");
  const start = page.getByRole("button", { name: "Start skirmish" });
  const started = () =>
    page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  const toMenu = async () => {
    await page.locator("#pause").click();
    await page.getByRole("button", { name: "Main menu", exact: true }).click();
    // Leaving a match under way asks first; confirm it.
    await expect(page.locator("#leave-match-dialog")).toBeVisible();
    await page.locator("#leave-match-confirm").click();
    await openAdvancedSetup(page);
  };
  const liveMatch = {
      live: true,
      territoryMemory: [true, true],
      restored: true,
    },
    classicMatch = { live: false, territoryMemory: null, restored: false };

  // Live sight chosen on the first menu, over the waiting Classic match: the
  // match is created under live sight, with its territory memory, so enemy
  // capture out of sight stays hidden and the match saves and restores.
  await live.click();
  await expect(live).toHaveAttribute("aria-pressed", "true");
  await expect(classic).toHaveAttribute("aria-pressed", "false");
  await closeAdvancedSetup(page);
  await start.click();
  await started();
  expect(await sightRule(page)).toEqual(liveMatch);

  // Restarting keeps the choice, and so does going back to the menu.
  await page.locator("#pause").click();
  await page.getByRole("button", { name: "Restart skirmish" }).click();
  await page.getByRole("button", { name: "Confirm restart" }).click();
  await started();
  expect(await sightRule(page)).toEqual(liveMatch);
  await toMenu();
  await expect(live).toHaveAttribute("aria-pressed", "true");

  // Classic after a live-sight match, on the same map: no live-sight memory
  // is left in the state, so it saves and restores as Classic.
  await classic.click();
  await expect(classic).toHaveAttribute("aria-pressed", "true");
  await closeAdvancedSetup(page);
  await start.click();
  await started();
  expect(await sightRule(page)).toEqual(classicMatch);
  await toMenu();
  await expect(classic).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});
