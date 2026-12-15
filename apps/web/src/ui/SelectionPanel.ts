import { refreshFreezeShotButton } from "../input/freeze-shot";
import { hasPatrolUnit } from "../input/patrol";
import { updateAmbushPanel } from "./ambush-panel";
import { targetingAmbush } from "../input/ambush";
import { pieceAbilityStat } from "./piece-stats";
import type Phaser from "phaser";
import { TICKS_PER_SECOND, TILE, type Entity } from "@bac/shared";
import {
  IRON_CURTAIN_RADIUS,
  IRON_CURTAIN_TICKS,
  SCATTERED_AIRSTRIKE_COST,
  domainOf,
  terrainLabel,
} from "@bac/content";
import {
  airstrikeAvailability,
  smokeAvailability,
  ironCurtainAvailability,
  canHoldPosition,
  entityElevation,
  hasVantageBonus,
  headquarters,
  isEntrenched,
  isUnit,
  trenchReadiness,
  isGroundUnit,
  tileOf,
  validateCommand,
} from "@bac/simulation";
import { updateBuildButtons } from "./build-buttons";
import { updateDroneButton } from "./drone-button";
import { updateReconButton } from "./recon-button";
import { updateSellButton } from "./sell-button";
import { updateUnitUpgradeButtons } from "./unit-upgrade-button";
import { updateBaseBlastButton } from "./base-blast-button";
import { updateReturnCargoButton } from "./return-cargo-button";
import { updateRearmButton } from "./rearm-button";
import { updateUnloadButton } from "./unload-button";
import { updateCategoryRallyButtons } from "./category-rally-buttons";
import { updateCamouflageButton } from "./camouflage-button";
import { updateScatterButton } from "./scatter-button";
import { settings } from "../settings";
import { closeMoreOrders } from "./more-orders";
import { updateClearObstacleButton } from "./clear-obstacle-button";
import { updatePontoonButton } from "./pontoon-button";
import { targetingPontoon } from "../input/pontoon";
import { placingBuilding } from "../input/building";
import {
  scatteredTargets,
  targetingAirstrike,
  targetingScatteredAirstrike,
} from "../input/airstrike";
import { targetingTrench, trenchMode } from "../input/trench";
import { cancelLineDeploy, targetingLineDeploy } from "../input/line-deploy";
import { fallBackUnavailable } from "../input/fall-back";
import { observed, view } from "../game/session";
import { crippledNote, describeOrder, unitName } from "./labels";
import { $ } from "./dom";
import { drawPortrait } from "../art/portraits";
import { updateControlHint } from "./control-hint";
import { updateResearchButton } from "./research-button";
import { updateStormStatus } from "./storm-status";
import { smokeStatus } from "./smoke-status";
import { targetingSmoke } from "../input/smoke";
import { ironCurtainStatus } from "./iron-curtain-status";
import { targetingIronCurtain } from "../input/iron-curtain";
import { updateScanButton } from "./scan-button";
import { updateDamageStat } from "./selection-damage";
import { updateClassesStat } from "./selection-classes";
import { updateUnitTypeFilter } from "./unit-type-filter";
import { visualUpgradeFor } from "../rendering/upgrade-look";
export class SelectionPanel {
  private portraitKey = "";
  private statsKind?: Entity["kind"];
  constructor(private readonly scene: Phaser.Scene) {}
  update(selected: Entity[]): void {
    document
      .querySelector(".selection-panel")
      ?.classList.toggle("is-empty", selected.length === 0);
    const team = document.querySelector<HTMLElement>(".portrait-team");
    if (team) team.textContent = "BLUE";
    const first = selected[0];
    $("selection-title").textContent =
      selected.length > 1
        ? `${selected.length} units selected`
        : first
          ? unitName(first)
          : "Your forces";
    $("selection-count").textContent = String(selected.length).padStart(2, "0");
    let firstTerrain: string | null = null;
    if (
      first &&
      selected.length === 1 &&
      isGroundUnit(first) &&
      domainOf(first.kind) === "ground"
    ) {
      const { tileX, tileY } = tileOf(first);
      firstTerrain = terrainLabel(
        view.state.map.terrain[tileY * view.state.map.width + tileX] ?? 0,
      );
    }
    const ambushing = selected.filter(
      (entity) => entity.owner === 0 && entity.ambush,
    ).length;
    const patrolling = selected.filter(
      ({ order }) => order.type === "patrol",
    ).length;
    const holding = selected.filter(
      ({ order }) => order.type === "hold-position",
    ).length;
    $("selection-description").textContent = first
      ? selected.length > 1
        ? selected.every((e) => e.tunnel)
          ? "Underground squad · fights en route and exits automatically"
          : ambushing > 0
            ? `${ambushing} of ${selected.length} holding ambush · waiting for zone contact.`
            : holding > 0 && holding === selected.length
              ? `All ${selected.length} units holding position.`
              : holding > 0
                ? `${holding} of ${selected.length} units holding position.`
                : patrolling > 0
                  ? `${patrolling} of ${selected.length} units patrolling.`
                  : "Move together. Right click an enemy to engage."
        : isEntrenched(view.state, first)
          ? `${describeOrder(first, view.state)} · Entrenched (−35% damage)`
          : firstTerrain
            ? `${describeOrder(first, view.state)}${crippledNote(first)} · ${firstTerrain}`
            : `${describeOrder(first, view.state)}${crippledNote(first)}`
      : "Select a unit on the battlefield, or return to your headquarters.";
    const terrainBadge = $("selection-terrain");
    if (!first) {
      terrainBadge.hidden = true;
      terrainBadge.textContent = "";
      terrainBadge.title = "";
      terrainBadge.classList.remove("valley");
    } else {
      const elev = entityElevation(view.state, first);
      const vantage = hasVantageBonus(view.state, first);
      if (vantage) {
        terrainBadge.hidden = false;
        terrainBadge.textContent = "⌖ VANTAGE (+2 RNG · +15% DMG)";
        terrainBadge.title =
          "Controlled Vantage Point: +2 tile range, +15% downhill damage, and 3-tile forward turret construction.";
        terrainBadge.classList.remove("valley");
      } else if (elev > 0) {
        terrainBadge.hidden = false;
        terrainBadge.textContent = "▲ HIGH GROUND (+1 RNG · +15% DMG)";
        terrainBadge.title =
          "High Ground: +1 tile range and +15% damage against lower targets.";
        terrainBadge.classList.remove("valley");
      } else if (elev < 0) {
        terrainBadge.hidden = false;
        terrainBadge.textContent = "▼ VALLEY (-20% UPHILL)";
        terrainBadge.title =
          "Valley Floor: -0.5 tile range and -20% damage when firing uphill.";
        terrainBadge.classList.add("valley");
      } else {
        terrainBadge.hidden = true;
        terrainBadge.textContent = "";
        terrainBadge.title = "";
        terrainBadge.classList.remove("valley");
      }
    }
    const kind = selected.length === 1 ? first?.kind : undefined;
    if (kind !== this.statsKind) {
      const stat = kind && pieceAbilityStat(kind);
      const ability = $("selection-ability");
      ability.hidden = !stat;
      ability.textContent = stat ? `${stat.label}: ${stat.value}` : "";
      this.statsKind = kind;
    }
    const health = selected.reduce((sum, e) => sum + e.health, 0),
      maxHealth = selected.reduce((sum, e) => sum + e.maxHealth, 0);
    $("health-label").textContent = first ? "INTEGRITY" : "NO SELECTION";
    $("health-value").textContent = first ? `${health} / ${maxHealth}` : "—";
    $("health-fill").style.width =
      `${maxHealth ? (health / maxHealth) * 100 : 0}%`;
    const shield = selected.reduce((sum, e) => sum + e.shield, 0);
    const maxShield = selected.reduce((sum, e) => sum + e.maxShield, 0);
    const hasShield = maxShield > 0;
    $("selection-shield").hidden = !hasShield;
    $("shield-track").hidden = !hasShield;
    $("selection-shield").classList.toggle(
      "depleted",
      hasShield && shield === 0,
    );
    $("shield-label").textContent = hasShield ? "SHIELD" : "NO SHIELD";
    $("shield-value").textContent = hasShield
      ? `${shield} / ${maxShield}`
      : "—";
    $("shield-fill").style.width =
      `${hasShield ? (shield / maxShield) * 100 : 0}%`;
    // Redrawn whenever the selected kind, owner, or observed upgrade state changes,
    // and after the selection empties (restart, for example), from the current artwork.
    const obs = observed();
    const firstUpgrade = first
      ? visualUpgradeFor(obs, first.kind, first.owner)
      : null;
    const upgradeBadge = $("selection-upgrade");
    const showUpgradeBadge = selected.length === 1 && firstUpgrade !== null;
    upgradeBadge.hidden = !showUpgradeBadge;
    if (showUpgradeBadge && firstUpgrade) {
      if (upgradeBadge.textContent !== firstUpgrade.label) {
        upgradeBadge.textContent = firstUpgrade.label;
      }
    }
    const key = first
      ? `${first.kind}-${first.owner}-${firstUpgrade ? "up" : "base"}`
      : "";
    if (!first) this.portraitKey = "";
    else if (
      key !== this.portraitKey ||
      $("portrait").dataset.portrait === "garrison"
    ) {
      const portrait = $<HTMLCanvasElement>("portrait");
      if (
        drawPortrait(
          this.scene,
          first.kind,
          first.owner,
          portrait,
          firstUpgrade !== null,
        )
      ) {
        portrait.dataset.portrait = `${first.kind}-${first.owner}`;
        portrait.dataset.upgraded = firstUpgrade !== null ? "true" : "false";
        this.portraitKey = key;
      }
    }
    const mine = $<HTMLButtonElement>("place-mine");
    mine.hidden =
      selected.length !== 1 ||
      !!first?.tunnel ||
      (first?.kind !== "soldier" && first?.kind !== "shielded-sentinel");
    if (!mine.hidden && first) {
      const result = validateCommand(view.state, {
        type: "place-mine",
        playerId: 0,
        tick: view.state.tick,
        sentinelId: first.id,
      });
      mine.disabled = !view.started || view.paused || !result.ok;
      mine.title = view.paused
        ? "Resume the match to place a mine."
        : result.ok
          ? "Place a visible crystal mine on this tile."
          : result.reason;
      mine.setAttribute("aria-description", mine.title);
    }
    const hq = headquarters(view.state, 0);
    const trench = $<HTMLButtonElement>("dig-trench");
    trench.hidden = mine.hidden;
    const trenching = targetingTrench() !== undefined;
    const digging = trenching && trenchMode() === "dig";
    const filling = trenching && trenchMode() === "fill";
    const fill = $<HTMLButtonElement>("fill-trench");
    fill.hidden = mine.hidden;
    fill.disabled =
      !view.started || view.paused || view.state.outcome !== "playing";
    fill.setAttribute("aria-pressed", String(filling));
    fill.classList.toggle("active", filling);
    fill.title = "Fill an adjacent friendly trench and recover half its cost.";
    trench.setAttribute("aria-pressed", String(digging));
    trench.classList.toggle("active", digging);
    if (!trench.hidden && first) {
      const ready = trenchReadiness(view.state, 0, first.id);
      trench.disabled =
        !view.started ||
        view.paused ||
        view.state.outcome !== "playing" ||
        (!digging && !ready.ok);
      trench.title = view.paused
        ? "Resume the match to dig a trench."
        : ready.ok
          ? "Dig a trench on or within 2 tiles: friendly infantry gain 35% cover inside while enemy units and vehicles are blocked."
          : ready.reason;
      trench.setAttribute("aria-description", trench.title);
    }
    const airstrike = $<HTMLButtonElement>("airstrike");
    airstrike.hidden = !hq;
    const targeting = targetingAirstrike();
    const placement = placingBuilding();
    updateControlHint(selected, targeting, placement);
    updateStormStatus(selected);
    updateScanButton();
    updateResearchButton();
    updateDamageStat(selected);
    updateClassesStat(selected);
    updateUnitTypeFilter();
    const extended = settings().showExtendedUnitDetails;
    $("selection-description").hidden = !extended;
    if (!extended) {
      $("selection-ability").hidden = true;
      $("selection-damage").hidden = true;
      $("selection-classes").hidden = true;
    }
    const scattered = targetingScatteredAirstrike();
    const standard = targeting && !scattered;
    const scatteredButton = $<HTMLButtonElement>("scattered-airstrike");
    scatteredButton.hidden = !hq;
    scatteredButton.setAttribute("aria-pressed", String(scattered));
    scatteredButton.classList.toggle("active", scattered);
    if (hq) {
      const ready = airstrikeAvailability(
        view.state,
        0,
        hq.id,
        true,
        SCATTERED_AIRSTRIKE_COST,
      );
      scatteredButton.disabled =
        !view.started ||
        view.paused ||
        view.state.outcome !== "playing" ||
        (!scattered && !ready.ok);
      scatteredButton.title = ready.ok
        ? "Select three distinct tiles within a 7×7 area."
        : ready.reason;
    }
    const count = scatteredTargets().length;
    $("scattered-airstrike-actions").hidden = !scattered;
    $("scattered-airstrike-count").textContent = `${count}/3 targets`;
    $<HTMLButtonElement>("confirm-scattered-airstrike").disabled =
      count !== 3 || view.paused;
    airstrike.setAttribute("aria-pressed", String(standard));
    airstrike.classList.toggle("active", standard);
    if (!airstrike.hidden && hq) {
      const ready = airstrikeAvailability(view.state, 0, hq.id);
      airstrike.disabled =
        !view.started ||
        view.paused ||
        view.state.outcome !== "playing" ||
        (!standard && !ready.ok);
      airstrike.title = ready.ok
        ? "Choose the center of a three-tile flyover."
        : ready.reason;
      airstrike.setAttribute("aria-description", airstrike.title);
    }
    // The Smoke Screen (#630), beside the airstrike.
    const smokeButton = $<HTMLButtonElement>("smoke-screen");
    smokeButton.hidden = !hq;
    const smoking = targetingSmoke();
    smokeButton.setAttribute("aria-pressed", String(smoking));
    smokeButton.classList.toggle("active", smoking);
    if (hq) {
      const ready = smokeAvailability(view.state, 0, hq.id);
      smokeButton.disabled =
        !view.started ||
        view.paused ||
        view.state.outcome !== "playing" ||
        (!smoking && !ready.ok);
      smokeButton.title = ready.ok
        ? "Lay a 15-second cloud on explored ground: ground units and buildings cannot fire directly across its edge, either way. Aircraft and area damage are unaffected."
        : ready.reason;
      smokeButton.setAttribute("aria-description", smokeButton.title);
      $("smoke-screen-status").textContent = smokeStatus(view.state, 0);
    }
    // The Iron Curtain (#810), beside the Smoke Screen.
    const curtainButton = $<HTMLButtonElement>("iron-curtain");
    curtainButton.hidden = !hq;
    const shielding = targetingIronCurtain();
    curtainButton.setAttribute("aria-pressed", String(shielding));
    curtainButton.classList.toggle("active", shielding);
    if (hq) {
      const ready = ironCurtainAvailability(view.state, 0, hq.id);
      curtainButton.disabled =
        !view.started ||
        view.paused ||
        view.state.outcome !== "playing" ||
        (!shielding && !ready.ok);
      curtainButton.title = ready.ok
        ? `Click explored ground: your units and buildings whose centre is within ${IRON_CURTAIN_RADIUS / TILE} tiles take no damage for ${IRON_CURTAIN_TICKS / TICKS_PER_SECOND} seconds, and still move and fight. A protected building cannot be captured.`
        : ready.reason;
      curtainButton.setAttribute("aria-description", curtainButton.title);
      $("iron-curtain-status").textContent = ironCurtainStatus(view.state, 0);
    }
    updateBaseBlastButton();
    updateDroneButton();
    updateReconButton();
    const priorityControl = $("sniper-priority-control");
    const prioritySelect = $<HTMLSelectElement>("sniper-priority");
    const ownTower =
      selected.length === 1 &&
      first?.kind === "sniper-tower" &&
      first.owner === 0 &&
      first.health > 0;
    priorityControl.hidden = !ownTower;
    prioritySelect.disabled =
      !ownTower ||
      !view.started ||
      view.paused ||
      view.state.outcome !== "playing";
    if (ownTower && first)
      prioritySelect.value = first.sniperTargetPriority ?? "nearest";
    updateBuildButtons();
    updateSellButton(selected);
    updateUnitUpgradeButtons(selected);
    updateReturnCargoButton(selected);
    updateRearmButton(selected);
    updateUnloadButton(selected);
    updateCategoryRallyButtons(selected);
    updateCamouflageButton(selected);
    updateScatterButton(selected);
    updateClearObstacleButton(selected);
    updatePontoonButton(selected);
    updateAmbushPanel(selected);
    const onlyHqSelected =
      selected.length === 1 && first?.kind === "headquarters";
    document.querySelector<HTMLElement>(".order-actions")!.hidden =
      onlyHqSelected;
    const moreToggle = $<HTMLButtonElement>("more-orders-toggle");
    moreToggle.hidden = onlyHqSelected || selected.length === 0;
    // Tray lives outside the selection card, so clear it whenever orders hide.
    if (onlyHqSelected || selected.length === 0) closeMoreOrders();
    $("portrait").hidden = !first;
    $("portrait-placeholder").hidden = !!first;
    const hasCombatUnit = hasPatrolUnit(selected);
    // The units that armed attack move are gone (#450): disarm as Esc would,
    // so the next click selects instead of issuing an order to nobody.
    if (!hasCombatUnit) view.attackMode = false;
    $<HTMLButtonElement>("attack-move").disabled =
      !hasCombatUnit || view.paused || !view.started;
    $<HTMLButtonElement>("stop").disabled =
      !selected.some((e) => !e.tunnel && isUnit(e)) ||
      view.paused ||
      !view.started;
    const fallBack = $<HTMLButtonElement>("fall-back");
    const fallBackReason = fallBackUnavailable(selected);
    fallBack.disabled = fallBackReason !== undefined;
    fallBack.title =
      fallBackReason ??
      "Move selected ground combat units toward your headquarters.";
    refreshFreezeShotButton(selected);
    const holdButton = $<HTMLButtonElement>("hold-position");
    const holdEligible = selected.filter(canHoldPosition);
    const holdingCombat = holdEligible.filter(
      (e) => e.order.type === "hold-position",
    ).length;
    const allHolding =
      holdEligible.length > 0 && holdingCombat === holdEligible.length;
    const partialHolding =
      holdingCombat > 0 && holdingCombat < holdEligible.length;
    const onlyUavs =
      holdEligible.length === 0 &&
      selected.length > 0 &&
      selected.every((e) => Boolean(e.uav));
    holdButton.disabled =
      !holdEligible.length ||
      !view.started ||
      view.paused ||
      view.state.outcome !== "playing";
    holdButton.title = onlyUavs
      ? "UAVs circle their loiter point and cannot hold position."
      : "Hold position (Shift+X): stay anchored and fire only at enemies in range (excludes UAVs and non-combat units).";
    holdButton.setAttribute(
      "aria-pressed",
      allHolding ? "true" : partialHolding ? "mixed" : "false",
    );
    holdButton.classList.toggle("active", allHolding);
    holdButton.classList.toggle("partial", partialHolding);
    $("attack-move").classList.toggle("active", view.attackMode);
    const patrol = $<HTMLButtonElement>("patrol");
    patrol.disabled =
      !hasCombatUnit ||
      !view.started ||
      view.paused ||
      view.state.outcome !== "playing";
    if (patrol.disabled) view.patrolMode = false;
    patrol.setAttribute("aria-pressed", String(view.patrolMode));
    patrol.classList.toggle("active", view.patrolMode);
    const deployLine = $<HTMLButtonElement>("deploy-line");
    const lineEligible = selected.some((e) => !e.tunnel && isUnit(e));
    deployLine.disabled =
      !lineEligible ||
      !view.started ||
      view.paused ||
      view.state.outcome !== "playing";
    if (deployLine.disabled && targetingLineDeploy()) cancelLineDeploy();
    const lineActive = targetingLineDeploy();
    deployLine.setAttribute("aria-pressed", String(lineActive));
    deployLine.classList.toggle("active", lineActive);
    $("game").classList.toggle(
      "attack-cursor",
      view.attackMode ||
        view.patrolMode ||
        lineActive ||
        targetingAmbush() ||
        targetingPontoon() ||
        targeting ||
        !!placement,
    );
  }
}
