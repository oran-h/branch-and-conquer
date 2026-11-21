import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "./style.css";
import { battle, startRenderer } from "./game/create-renderer";
import { showProductionPortraits } from "./ui/production-portraits";
import { mountLayout } from "./ui/layout";
import { bindControls } from "./ui/controls";
import { CommandPanel } from "./ui/CommandPanel";
import { TutorialCard } from "./ui/tutorial-card";
import { returnToMenu } from "./ui/main-menu";
import { installObservations } from "./debug/observations";
import { Minimap } from "./ui/Minimap";
import type { BattlefieldCamera } from "./camera/BattlefieldCamera";
import { cancelAirstrike, targetingAirstrike } from "./input/airstrike";
import { cancelPlacement, placingBuilding } from "./input/building";
import { issueGroundOrder } from "./input/ground-order";
import { observed, view } from "./game/session";
import { $ } from "./ui/dom";
import { initSettings } from "./settings";
initSettings();
mountLayout(document.querySelector<HTMLDivElement>("#app")!);
const game = startRenderer($("game"));
if (game) {
  void battle.ready.then(() => {
    showProductionPortraits(battle);
    $<HTMLButtonElement>("start").disabled = false;
    $<HTMLButtonElement>("start-survival").disabled = false;
    $<HTMLButtonElement>("home").disabled = false;
  });
  $("game").querySelector("canvas")?.setAttribute("aria-label", "Battlefield");
  bindControls(battle);
  const panel = new CommandPanel(battle, () => battle.camera);
  const tutorialCard = new TutorialCard(battle, () => returnToMenu(battle));
  const uiTimer = window.setInterval(() => {
    panel.update();
    tutorialCard.update();
  }, 100);
  const minimap = new Minimap(
    $<HTMLCanvasElement>("minimap"),
    () => battle.camera as BattlefieldCamera | undefined,
    (destination, queued) => {
      if (!view.started || view.paused || view.state.outcome !== "playing")
        return;
      if (placingBuilding() || targetingAirstrike()) {
        if (placingBuilding()) {
          cancelPlacement();
          view.message = "Construction cancelled.";
        }
        if (targetingAirstrike()) {
          cancelAirstrike();
          view.message = "Airstrike cancelled.";
        }
        return;
      }
      if (issueGroundOrder(destination, queued)) battle.markOrder(destination);
    },
  );
  let minimapFrame = 0;
  const drawMinimap = (now: number) => {
    minimap.render(observed(), now);
    minimapFrame = window.requestAnimationFrame(drawMinimap);
  };
  minimapFrame = window.requestAnimationFrame(drawMinimap);
  window.addEventListener(
    "pagehide",
    () => {
      window.clearInterval(uiTimer);
      window.cancelAnimationFrame(minimapFrame);
      game.destroy(true);
    },
    { once: true },
  );
  if (import.meta.env.DEV) installObservations(battle);
}
