import type { BattleScene } from "../game/BattleScene";
import { UNIT_KINDS } from "@bac/content";
import { view, issue, togglePause } from "../game/session";
import { toggleAirstrike } from "../input/airstrike";
import { toggleTrench } from "../input/trench";
import { toggleDrone } from "../input/drone";
import { toggleRecon } from "../input/recon";
import { guardStaleFocus, releasePointerFocus } from "../input/focused-control";
import { toggleAttackMove } from "../input/attack-move";
import { togglePatrol } from "../input/patrol";
import { activeProducer, produceUnit } from "../input/production";
import { $ } from "./dom";
import { downloadDiagnostics } from "../diagnostics";
import { bindBuildButtons } from "./build-buttons";
import { bindSellButton } from "./sell-button";
import { bindUnitUpgradeButtons } from "./unit-upgrade-button";
import { bindBaseBlastButton } from "./base-blast-button";
import { bindProductionGroups } from "./production-buttons";
import { bindProductionDetail } from "./production-detail";
import { bindReturnCargoButton } from "./return-cargo-button";
import { bindCamouflageButton } from "./camouflage-button";
import { bindClearObstacleButton } from "./clear-obstacle-button";
import { bindDemolishBridgeButton } from "./demolish-bridge-button";
import { bindResultInspection } from "./result-screen";
import { bindReplay } from "./replay-bar";
import { bindMainMenu } from "./main-menu";
import { bindFieldManual } from "./help-dialog";
import { bindSettings } from "./settings-dialog";
import { bindControlHint } from "./control-hint";
import { bindPersonalBests } from "./personal-bests";
import { bindResearchButton } from "./research-button";
import { bindScanButton } from "./scan-button";
import { bindIdleHarvestersButton } from "./idle-harvesters-button";
import { bindTunnelControls } from "./tunnel-panel";
import { bindEventFeed } from "./event-feed-panel";
import { bindRestartConfirmation } from "./restart-confirmation";
export function bindControls(battle: BattleScene): void {
  guardStaleFocus(document);
  // Only the command panel: its production and order buttons are clicked
  // mid-match, right before Space is pressed to pause (#483).
  releasePointerFocus(document.querySelector<HTMLElement>("aside.sidebar")!);
  $("download-diagnostics").addEventListener("click", () =>
    downloadDiagnostics(view.state),
  );
  bindSettings();
  bindFieldManual();
  bindControlHint();
  bindMainMenu(battle);
  bindIdleHarvestersButton(() => battle.camera);
  bindEventFeed(() => battle.camera);
  bindResultInspection();
  bindReplay(battle);
  bindPersonalBests();
  $("restart").addEventListener("click", () => {
    $("result-screen").hidden = true;
    battle.restart();
  });
  bindRestartConfirmation(() => {
    // Hide the banner now, like Start and Play again hide their screens, so a
    // second key press cannot reach its still-focused button.
    $("paused-banner").hidden = true;
    battle.restart();
  });
  $("pause").addEventListener("click", togglePause);
  $("home").addEventListener("click", () => battle.selectHeadquarters());
  $("select-army").addEventListener("click", () => battle.selectArmy());
  $("stop").addEventListener("click", () => battle.stopSelected());
  $("place-mine").addEventListener("click", () => {
    const [sentinelId] = view.selected;
    if (
      view.selected.length === 1 &&
      sentinelId !== undefined &&
      issue({ type: "place-mine", sentinelId })
    )
      view.message = "Mine placement ordered.";
  });
  $("dig-trench").addEventListener("click", toggleTrench);
  $("airstrike").addEventListener("click", toggleAirstrike);
  bindScanButton();
  $("strike-drone").addEventListener("click", toggleDrone);
  $("recon-drone").addEventListener("click", toggleRecon);
  bindResearchButton();
  bindBuildButtons();
  bindTunnelControls();
  bindSellButton();
  bindUnitUpgradeButtons();
  bindReturnCargoButton();
  bindCamouflageButton();
  bindBaseBlastButton();
  bindClearObstacleButton();
  bindDemolishBridgeButton();
  $("attack-move").addEventListener("click", toggleAttackMove);
  $("patrol").addEventListener("click", togglePatrol);
  bindProductionGroups();
  bindProductionDetail();
  for (const kind of UNIT_KINDS)
    $(`produce-${kind}`).addEventListener("click", () => produceUnit(kind));
  $("queue").addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      "button[data-production-id]",
    );
    // The queue on screen belongs to the headquarters or to the selected Port.
    const producer = activeProducer();
    if (button && !button.disabled && producer)
      issue({
        type: "cancel",
        headquartersId: producer.id,
        productionId: Number(button.dataset.productionId),
      });
  });
}
