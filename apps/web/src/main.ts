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
import { TacticalMarkerControls } from "./ui/tactical-marker-controls";
import { TutorialCard } from "./ui/tutorial-card";
import { returnToMenu } from "./ui/main-menu";
import { installObservations } from "./debug/observations";
import { Minimap } from "./ui/Minimap";
import { bindGraphicsReset } from "./ui/graphics-reset-dialog";
import type { BattlefieldCamera } from "./camera/BattlefieldCamera";
import { cancelAirstrike, targetingAirstrike } from "./input/airstrike";
import { cancelPlacement, placingBuilding } from "./input/building";
import { issueGroundOrder } from "./input/ground-order";
import { handleAmbushClick } from "./input/ambush";
import {
  abandonCategoryRally,
  handleCategoryRallyClick,
} from "./input/category-rally";
import { handlePatrolClick } from "./input/patrol";
import { observed, view } from "./game/session";
import { $ } from "./ui/dom";
import { initSettings } from "./settings";
import { bindVoiceAnnouncer, updateVoice } from "./voice/voice-announcer";
import { installGlobalCrashHandlers } from "./crash/crash-guard";
import { bindVersionNotice } from "./ui/version-notice";
import { bindSidebarResize } from "./ui/sidebar-resize";
import { registerCombatSamples } from "./soundscape/register-samples";
import { ensureSamplesLoaded } from "./soundscape/sample-bank";
installGlobalCrashHandlers(window, () =>
  view.started ? view.state.tick : null,
);
registerCombatSamples();
ensureSamplesLoaded();
initSettings();
mountLayout(document.querySelector<HTMLDivElement>("#app")!);
const game = startRenderer($("game"));
// Tell the player when a newer build is live (#816).
bindVersionNotice();
if (game) {
  void battle.ready.then(() => {
    showProductionPortraits(battle);
    $<HTMLButtonElement>("start").disabled = false;
    $<HTMLButtonElement>("start-laboratory").disabled = false;
    $<HTMLButtonElement>("home").disabled = false;
  });
  $("game").querySelector("canvas")?.setAttribute("aria-label", "Battlefield");
  const panel = new CommandPanel(battle, () => battle.camera);
  bindControls(battle, () => panel.update());
  const unbindVoice = bindVoiceAnnouncer();
  // Hold the match and tell the player while the browser resets the GPU (#799).
  bindGraphicsReset(game);
  // Follow a resized Command panel at once; Phaser otherwise only notices a
  // parent size change on its periodic check (#188).
  bindSidebarResize(() => {
    game.scale.getParentBounds();
    game.scale.refresh();
  });
  const markerControls = new TacticalMarkerControls(() => battle.camera);
  const tutorialCard = new TutorialCard(battle, () => returnToMenu(battle));
  const uiTimer = window.setInterval(() => {
    panel.update();
    markerControls.update();
    tutorialCard.update();
    updateVoice();
  }, 100);
  const minimap = new Minimap(
    $<HTMLCanvasElement>("minimap"),
    () => battle.camera as BattlefieldCamera | undefined,
    (destination, queued) => {
      if (!view.started || view.paused || view.state.outcome !== "playing")
        return;
      if (handleAmbushClick(2, false, destination)) return;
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
      // A minimap right-click cancels aiming a category rally point (#544).
      if (abandonCategoryRally()) return;
      // Like a right-click on the battlefield, a minimap right-click cancels
      // patrol targeting instead of sending a plain move (#380).
      if (view.patrolMode) {
        view.patrolMode = false;
        return;
      }
      if (issueGroundOrder(destination, queued)) battle.markOrder(destination);
    },
    // A left-click on the minimap sets the destination of an armed attack
    // move or patrol, like a battlefield click, instead of moving the camera.
    (destination, queued) => {
      if (!view.started || view.paused || view.state.outcome !== "playing")
        return false;
      if (handleCategoryRallyClick(0, false, destination)) return true;
      if (view.attackMode) {
        if (issueGroundOrder(destination, queued))
          battle.markOrder(destination);
        return true;
      }
      return (
        handleAmbushClick(0, false, destination) ||
        handlePatrolClick(0, false, destination)
      );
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
      unbindVoice();
      window.cancelAnimationFrame(minimapFrame);
      game.destroy(true);
    },
    { once: true },
  );
  if (import.meta.env.DEV) installObservations(battle);
}
