import type { Page } from "@playwright/test";

/**
 * Staged fixture, not gameplay: marks the whole battlefield as explored by
 * the player, as if their scouts had already seen it. Click-targeting cases
 * use it so enemies and far crystal fields are drawn and clickable without
 * a long scouting trip; `fog-of-war.spec.ts` covers exploration itself.
 */
export async function exploreBattlefield(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // The root-relative session module works from any checkout.
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { state: { explored: number[][] } };
    };
    view.state.explored[0]!.fill(1);
    // `viewDrawn` only follows the camera. Wait until two frames have been
    // rendered, so drawing everything newly revealed (the shroud, crystals
    // and enemy sprites) is finished before the caller measures or clicks.
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}
