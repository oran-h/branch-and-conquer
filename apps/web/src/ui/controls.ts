import { toggleFreezeShot } from "../input/freeze-shot";
import { bindSandboxPanel } from "./sandbox-panel";
import type { BattleScene } from "../game/BattleScene";
import { UNIT_KINDS } from "@bac/content";
import { isSniperTargetPriority } from "@bac/shared";
import { view, issue, togglePause } from "../game/session";
import { bindAmbushButtons } from "./ambush-panel";
import {
  cancelAirstrike,
  confirmScatteredAirstrike,
  toggleAirstrike,
} from "../input/airstrike";
import { toggleTrench } from "../input/trench";
import { toggleDrone } from "../input/drone";
import { toggleRecon } from "../input/recon";
import {
  guardStaleFocus,
  releasePointerFocus,
  trackPointerActivation,
} from "../input/focused-control";
import { toggleAttackMove } from "../input/attack-move";
import { togglePatrol } from "../input/patrol";
import { toggleLineDeploy } from "../input/line-deploy";
import { holdSelected } from "../input/selection";
import { fallBackSelected } from "../input/fall-back";
import {
  activeProducer,
  produceUnit,
  setProductionBatchSize,
} from "../input/production";
import { $ } from "./dom";
import { downloadDiagnostics } from "../diagnostics";
import { bindBuildButtons } from "./build-buttons";
import { bindSellButton } from "./sell-button";
import { bindSelectionCardHeight } from "./selection-card-height";
import { bindUnitUpgradeButtons } from "./unit-upgrade-button";
import { bindBaseBlastButton } from "./base-blast-button";
import { bindProductionGroups } from "./production-buttons";
import { bindProductionDetail } from "./production-detail";
import { bindReturnCargoButton } from "./return-cargo-button";
import { bindRearmButton } from "./rearm-button";
import { bindUnloadButton } from "./unload-button";
import { bindCategoryRallyButtons } from "./category-rally-buttons";
import { bindCamouflageButton } from "./camouflage-button";
import { bindScatterButton } from "./scatter-button";
import { bindClearObstacleButton } from "./clear-obstacle-button";
import { bindPontoonButton } from "./pontoon-button";
import { bindResultInspection } from "./result-screen";
import { bindReplay } from "./replay-bar";
import { bindMainMenu, returnToMenu } from "./main-menu";
import { bindFieldManual } from "./help-dialog";
import { bindSettings } from "./settings-dialog";
import { bindPhoneModeUi } from "./phone-mode-ui";
import { bindSidebarSheet } from "./sidebar-sheet";
import { bindTopbarHeight } from "./topbar-height";
import { bindControlHint } from "./control-hint";
import { bindNextStepsPanel } from "./next-steps-panel";
import { bindPersonalBests } from "./personal-bests";
import { bindResearchButton } from "./research-button";
import { bindStormButton } from "./storm-status";
import { toggleSmoke } from "../input/smoke";
import { toggleIronCurtain } from "../input/iron-curtain";
import { bindScanButton } from "./scan-button";
import { bindIdleHarvestersButton } from "./idle-harvesters-button";
import {
  selectDamagedCombatUnits,
  selectIdleCombatUnits,
} from "../input/selection";
import { selectArmyShortcutAllowed } from "../input/action-shortcuts";
import { bindTunnelControls } from "./tunnel-panel";
import { bindEventFeed } from "./event-feed-panel";
import { bindUnitTypeFilter } from "./unit-type-filter";
import { bindMoreOrders } from "./more-orders";
import { markBattlefieldPress } from "../input/battlefield-press";
import {
  bindRestartConfirmation,
  bindRestartLava,
  bindRestartNuke,
  bindRestartTsunami,
  disarmRestart,
} from "./restart-confirmation";
import { playRestartFlash } from "./restart-flash";
import { playRestartLava } from "./restart-lava";
import { playRestartNuke } from "./restart-nuke";
import { playRestartTsunami } from "./restart-tsunami";
export function bindControls(
  battle: BattleScene,
  refreshUi?: () => void,
): void {
  guardStaleFocus(document);
  trackPointerActivation(document);
  markBattlefieldPress(document.querySelector<HTMLElement>(".battlefield")!);
  // Buttons clicked mid-match, right before Space is pressed to pause: the
  // command panel (#483), and the top bar, the battlefield's Headquarters
  // button and the status bar (#563). Dialogs are excluded: a button inside
  // an open modal dialog keeps focus there.
  for (const selector of [
    "aside.sidebar",
    "header.topbar",
    ".battlefield-actions",
    "footer.statusbar",
  ]) {
    releasePointerFocus(document.querySelector<HTMLElement>(selector)!);
  }
  $("download-diagnostics").addEventListener("click", () =>
    downloadDiagnostics(view.state),
  );
  bindSettings();
  bindPhoneModeUi();
  bindSidebarSheet();
  bindTopbarHeight();
  bindFieldManual();
  bindControlHint();
  bindNextStepsPanel();
  bindMainMenu(battle);
  bindSandboxPanel();
  bindIdleHarvestersButton(() => battle.camera);
  bindEventFeed(() => battle.camera);
  bindUnitTypeFilter();
  bindMoreOrders();
  bindResultInspection();
  bindReplay(battle, () => returnToMenu(battle));
  bindPersonalBests();
  const quickSelectOptions = $<HTMLDetailsElement>("quick-select-options");
  $("restart").addEventListener("click", () => {
    $("result-screen").hidden = true;
    battle.restart();
  });
  bindRestartConfirmation(() => {
    $("paused-banner").hidden = true;
    playRestartFlash(() => battle.restart());
  });
  bindRestartNuke(() => {
    $("paused-banner").hidden = true;
    playRestartNuke(() => battle.restart());
  });
  bindRestartLava(() => {
    $("paused-banner").hidden = true;
    playRestartLava(() => battle.restart());
  });
  bindRestartTsunami(() => {
    $("paused-banner").hidden = true;
    playRestartTsunami(() => battle.restart());
  });
  $("pause").addEventListener("click", togglePause);
  const pauseBanner = $("paused-banner");
  $("pause-resume").addEventListener("click", () => {
    if (!view.paused || pauseBanner.hidden) return;
    togglePause();
    pauseBanner.hidden = true;
    disarmRestart();
  });
  $("home").addEventListener("click", () => {
    battle.selectHeadquarters();
    refreshUi?.();
  });
  $("select-army").addEventListener("click", () => {
    battle.selectArmy();
    refreshUi?.();
  });
  $("select-idle-combat").addEventListener("click", () => {
    if (selectArmyShortcutAllowed(view)) {
      selectIdleCombatUnits();
      refreshUi?.();
    }
  });
  $("select-damaged-combat").addEventListener("click", () => {
    if (selectArmyShortcutAllowed(view) && selectDamagedCombatUnits()) {
      quickSelectOptions.open = false;
      quickSelectOptions.querySelector("summary")?.focus();
      refreshUi?.();
    }
  });
  $("stop").addEventListener("click", () => battle.stopSelected());
  bindPontoonButton();
  $("freeze-shot").addEventListener("click", toggleFreezeShot);
  $("hold-position").addEventListener("click", () => {
    holdSelected();
  });
  $("deploy-line").addEventListener("click", toggleLineDeploy);
  $("fall-back").addEventListener("click", fallBackSelected);
  $("place-mine").addEventListener("click", () => {
    const [sentinelId] = view.selected;
    if (
      view.selected.length === 1 &&
      sentinelId !== undefined &&
      issue({ type: "place-mine", sentinelId })
    )
      view.message = "Mine placement ordered.";
  });
  $("dig-trench").addEventListener("click", () => toggleTrench("dig"));
  $("fill-trench").addEventListener("click", () => toggleTrench("fill"));
  $("airstrike").addEventListener("click", () => toggleAirstrike());
  $("smoke-screen").addEventListener("click", toggleSmoke);
  $("iron-curtain").addEventListener("click", toggleIronCurtain);
  $("scattered-airstrike").addEventListener("click", () =>
    toggleAirstrike(true),
  );
  $("confirm-scattered-airstrike").addEventListener(
    "click",
    confirmScatteredAirstrike,
  );
  $("cancel-scattered-airstrike").addEventListener("click", () => {
    cancelAirstrike();
    view.message = "Airstrike cancelled.";
  });
  bindScanButton();
  $("strike-drone").addEventListener("click", toggleDrone);
  $("recon-drone").addEventListener("click", toggleRecon);
  bindResearchButton();
  bindStormButton();
  bindBuildButtons();
  bindTunnelControls();
  bindSellButton();
  bindSelectionCardHeight();
  bindUnitUpgradeButtons();
  bindReturnCargoButton();
  bindRearmButton();
  bindUnloadButton();
  bindCategoryRallyButtons();
  bindCamouflageButton();
  bindScatterButton();
  bindBaseBlastButton();
  bindClearObstacleButton();
  bindAmbushButtons();
  $("attack-move").addEventListener("click", toggleAttackMove);
  $("patrol").addEventListener("click", togglePatrol);
  $("sniper-priority").addEventListener("change", () => {
    const selected = view.selected;
    if (selected.length !== 1) return;
    const tower = view.state.entities.find(
      (e) => e.id === selected[0] && e.owner === 0 && e.kind === "sniper-tower",
    );
    if (!tower) return;
    const priority = $<HTMLSelectElement>("sniper-priority").value;
    if (isSniperTargetPriority(priority))
      issue({ type: "sniper-priority", buildingId: tower.id, priority });
  });
  bindProductionGroups();
  bindProductionDetail();
  $("batch-1").addEventListener("click", () => setProductionBatchSize(1));
  $("batch-5").addEventListener("click", () => setProductionBatchSize(5));
  for (const kind of UNIT_KINDS) {
    $(`produce-${kind}`).addEventListener("click", (event) =>
      produceUnit(kind, event.shiftKey),
    );
    document.getElementById(`repeat-${kind}`)?.addEventListener("click", () => {
      const hq = activeProducer();
      if (hq?.kind === "headquarters")
        issue({
          type: "set-repeat",
          headquartersId: hq.id,
          kind: hq.repeat === kind ? null : kind,
        });
    });
  }
  $("queue").addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      "button[data-production-id]",
    );
    // The visible queue belongs to the active producer (HQ or Port).
    const producer = activeProducer();
    if (!button || button.disabled || !producer) return;

    const productionId = Number(button.dataset.productionId);

    if (
      button.classList.contains("queue-up") ||
      button.classList.contains("queue-down")
    ) {
      // Reordering is currently supported only for HQ production.
      if (producer.kind !== "headquarters") return;

      const adjacentId = Number(button.dataset.adjacentId);

      if (
        Number.isSafeInteger(productionId) &&
        Number.isSafeInteger(adjacentId) &&
        adjacentId > 0
      ) {
        issue({
          type: "reorder-production",
          headquartersId: producer.id,
          productionId,
          adjacentId,
          direction: button.classList.contains("queue-up") ? "up" : "down",
        });
      }
    } else if (button.classList.contains("queue-cancel")) {
      issue({
        type: "cancel",
        headquartersId: producer.id,
        productionId,
      });
    }
  });
}
