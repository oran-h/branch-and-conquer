import { baseBlastButton } from "./base-blast-button";
import { helpDialog } from "./help-dialog";
import {
  AIRSTRIKE_COST,
  DRONE_MAX_STOCK,
  DRONE_START_STOCK,
  MINE_COST,
  RECON_COST,
  TRENCH_COST,
} from "@bac/content";
import { controlGroupBar } from "./ControlGroupPanel";
import { buildButtons } from "./build-buttons";
import { sellButton } from "./sell-button";
import { unitUpgradeButtons } from "./unit-upgrade-button";
import { camouflageButton } from "./camouflage-button";
import { returnCargoButton } from "./return-cargo-button";
import { clearObstacleButton } from "./clear-obstacle-button";
import { demolishBridgeButton } from "./demolish-bridge-button";
import { mainMenu } from "./main-menu";
import { resultScreen } from "./result-screen";
import { replayBar } from "./replay-bar";
import { fullscreenButton } from "./fullscreen";
import { settingsDialog } from "./settings-dialog";
import { almanacDialog } from "./almanac";
import { gameSpeedBadge } from "./game-speed";
import { enemyHqStatusMarkup } from "./enemy-hq-status";
import { researchButton } from "./research-button";
import { scanButton } from "./scan-button";
import { damageStat } from "./selection-damage";
import { classesStat } from "./selection-classes";
import { SELECT_ARMY_SHORTCUT } from "../input/action-shortcuts";
import { cameraControlsMarkup } from "./camera-controls";
import { tacticalMarkerMarkup } from "./tactical-marker-controls";
import { idleHarvestersButton } from "./idle-harvesters-button";
import { tunnelMarkup } from "./tunnel-panel";
import { eventFeedSection } from "./event-feed-panel";
import { survivalHud } from "./survival";
import { tutorialCard } from "./tutorial-card";
export function mountLayout(root: HTMLElement): void {
  root.innerHTML = `
  <header class="topbar">
    <a class="brand" href="/" aria-label="Branch and Conquer home"><span class="brand-mark" aria-hidden="true">B<span>↗</span></span><span>BRANCH <i>&</i> CONQUER<small>REAL-TIME STRATEGY</small></span></a>
    <div class="operation"><span class="live-dot"></span> <span id="operation-mode">SKIRMISH</span> <span class="divider">/</span> <span id="operation-map"></span></div>
    <span id="control-hint" class="topbar-hint" hidden><span class="topbar-hint-text"></span><span class="topbar-hint-full" aria-hidden="true"></span></span>
    <div class="resources"><span class="credit-icon" aria-hidden="true">◆</span><strong id="credits">360</strong><span class="credit-label">CREDITS</span><span id="crystal-income" title="Crystal credits delivered in the last 60 seconds of game time">+0/min</span></div>
    <div class="population-status" aria-label="Unit population"><span class="population-label">UNITS</span><span id="population">4 / 60</span></div>
    <div class="match-clock"><span>TIME</span><span id="match-time" aria-label="Elapsed match time">00:00</span>${gameSpeedBadge()}</div>${survivalHud()}
    <div class="top-actions">${idleHarvestersButton()}<button id="help" class="icon-button" title="How to play" aria-label="How to play">?</button><button id="audio" class="icon-button" aria-pressed="true" aria-label="Toggle sound" title="Toggle sound">♪</button><button id="pause" class="small-button">Pause <kbd>SPACE</kbd></button></div>
  </header>
  <main class="command-layout">
    <section class="battlefield" aria-label="Battlefield">
      <div id="game" aria-label="Real-time strategy battlefield"></div>
      <div class="map-heading"><span class="live-dot"></span><span><span id="map-name"></span><small id="map-details"></small></span></div>
      <div class="battlefield-actions">
        ${eventFeedSection()}
        <button id="return-to-results" class="small-button" type="button" title="Return to results (Escape)" hidden>Return to results</button>
        <button class="map-home" id="home" title="Select and focus headquarters (H)" disabled>⌖ <span>Headquarters</span> <kbd>H</kbd></button>
      </div>
      ${controlGroupBar()}
      ${tutorialCard()}
      ${replayBar()}
      <div id="paused-banner" class="paused-banner" hidden>MATCH PAUSED<span>Press Space to resume</span><span class="pause-actions"><button id="restart-match" class="text-button">Restart skirmish</button><button id="pause-settings" class="text-button">Settings</button><button id="pause-almanac" class="text-button">Almanac</button>${fullscreenButton("pause-fullscreen", "text-button")}<button id="pause-save" class="text-button" title="Save this match and return to the main menu">Save and leave</button><button id="pause-menu" class="text-button">Main menu</button></span><span id="restart-note" class="restart-note" role="status" aria-live="polite"></span></div>
    </section>
    <aside class="sidebar" aria-label="Command panel">
      <div class="sidebar-header"><span class="eyebrow">BLUE COMMAND</span>${enemyHqStatusMarkup()}</div>
      <section class="objective"><span class="objective-icon" aria-hidden="true">◇</span><div><h2 id="objective-title">Break their command.</h2><p id="objective-detail">Destroy red HQ · Protect harvesters.</p></div></section>
      <button id="select-army" class="army-button">Select combat units <kbd>${SELECT_ARMY_SHORTCUT}</kbd><span id="army-count">03</span></button>
      <section class="selection-panel">
        <section id="tunnel-panel" aria-label="Tunnel routes and underground troops" hidden></section>
        <div class="selection-overview">
          <div class="portrait-wrap"><canvas id="portrait" hidden></canvas><span id="portrait-placeholder">⌖</span><span id="selection-terrain" class="terrain-badge" hidden></span><span class="portrait-team">BLUE</span></div>
          <div class="selection-meta">
            <div class="selection-title"><h1 id="selection-title">Your forces</h1><span id="selection-count">00</span></div>
            <p id="selection-description">Select a unit on the battlefield, or return to your headquarters.</p>
            <div class="selection-health"><span id="health-label">NO SELECTION</span><span id="health-value">—</span></div>
            <div class="health-track"><span id="health-fill"></span></div>
            <div id="selection-shield" class="selection-health selection-shield" hidden><span id="shield-label">NO SHIELD</span><span id="shield-value">—</span></div>
            <div id="shield-track" class="health-track shield-track" hidden><span id="shield-fill"></span></div>
          </div>
        </div>
        ${damageStat()}
        ${classesStat()}
        <p id="selection-ability" class="selection-ability" hidden></p>
        <div class="order-actions"><button id="attack-move">Attack move <kbd>E</kbd></button><button id="patrol" aria-pressed="false">Patrol</button><button id="stop">Stop <kbd>X</kbd></button><button id="place-mine" hidden><span>Place mine</span><span>◆ ${MINE_COST}</span></button>${camouflageButton()}<button id="dig-trench" aria-pressed="false" hidden><span>Dig trench</span><span>◆ ${TRENCH_COST}</span></button><button id="airstrike" aria-pressed="false" hidden><span>Airstrike</span><span>◆ ${AIRSTRIKE_COST}</span></button><button id="strike-drone" aria-pressed="false" hidden><span>Strike drone</span><span id="drone-stock" class="drone-stock">${DRONE_START_STOCK} / ${DRONE_MAX_STOCK} ready</span><small id="drone-next" class="drone-next"></small><span class="drone-progress" aria-hidden="true"><span id="drone-progress-fill"></span></span></button>${scanButton()}<button id="recon-drone" aria-pressed="false" hidden><span>Recon drone</span><span>◆ ${RECON_COST}</span></button>${researchButton()}${baseBlastButton()}${buildButtons()}${returnCargoButton()}${clearObstacleButton()}${demolishBridgeButton()}${unitUpgradeButtons()}${sellButton()}</div>
      </section>
      <section class="production-panel">
        ${tunnelMarkup()}
        <div class="section-heading"><h2 id="production-title">Base production</h2></div>
        ${productionButtons()}
        <div class="queue-heading"><span>PRODUCTION QUEUE</span><span id="queue-count">0 / 5</span></div>
        <div id="queue" class="queue"><p class="empty-queue">Queue a unit to reinforce your base.</p></div>
      </section>
      <div class="minimap-panel">${tacticalMarkerMarkup()}<span id="base-blast-alert" role="status" aria-atomic="true"></span><span id="supply-alert" role="status" aria-atomic="true" aria-live="polite" data-state="" data-phase=""></span><span id="attack-alert" role="status" aria-atomic="true"></span><div class="camera-guide">WASD <span>Pan</span> · SCROLL <span>Zoom</span></div><div class="minimap-dock"><canvas id="minimap" class="minimap" role="img" aria-label="Minimap of the battlefield; unexplored ground is dark. Click or drag to move the camera."></canvas>${cameraControlsMarkup()}</div></div>
    </aside>
  </main>
  <footer class="statusbar"><div><span class="status-dot"></span><span id="message" role="status">Ready to take the field.</span></div><button id="toggle-control-hint" type="button" aria-controls="control-hint" aria-expanded="true" hidden>Hide control hint</button></footer>
  ${mainMenu()}
  ${resultScreen()}
  ${helpDialog()}
  ${settingsDialog()}
  ${almanacDialog()}
`;
}
import { productionButtons } from "./production-buttons";
