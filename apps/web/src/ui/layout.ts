import {
  deleteSaveDialog,
  replaceSaveDialog,
  saveSlotsDialog,
} from "./saved-game-ui";
import { ambushButtons } from "./ambush-panel";
import { helpDialog } from "./help-dialog";
import { MINE_COST, TRENCH_COST } from "@bac/content";
import { controlGroupBar } from "./ControlGroupPanel";
import { buildingSelectionButtons } from "./build-buttons";
import { sellButton } from "./sell-button";
import { keyShortcuts } from "./key-hint";
import { unitUpgradeButtons } from "./unit-upgrade-button";
import { camouflageButton } from "./camouflage-button";
import { returnCargoButton } from "./return-cargo-button";
import { rearmButton } from "./rearm-button";
import { unloadButton } from "./unload-button";
import { clearObstacleButton } from "./clear-obstacle-button";
import { pontoonButton } from "./pontoon-button";
import { leaveMatchConfirmationDialog, mainMenu } from "./main-menu";
import { resultScreen } from "./result-screen";
import { replayBar } from "./replay-bar";
import { fullscreenButton } from "./fullscreen";
import { settingsDialog } from "./settings-dialog";
import { almanacDialog } from "./almanac";
import { laboratoryDialog } from "./laboratory";
import { sandboxPanelMarkup } from "./sandbox-panel";
import { gameSpeedBadge } from "./game-speed";
import { enemyHqStatusMarkup } from "./enemy-hq-status";
import { stormButton } from "./storm-status";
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
import { nextStepsPanel } from "./next-steps-panel";
import { topbarBrand } from "./brand-logo";
import { productionButtons } from "./production-buttons";
import { sidebarDivider } from "./sidebar-resize";
export function mountLayout(root: HTMLElement): void {
  root.innerHTML = `
  <header class="topbar">
    ${topbarBrand()}
    <div class="operation"><span class="live-dot"></span> <span id="operation-mode">SKIRMISH</span> <span class="divider">/</span> <span id="operation-map"></span></div>
    <span id="control-hint" class="topbar-hint" hidden><span class="topbar-hint-text"></span><span class="topbar-hint-full" aria-hidden="true"></span></span>
    <div class="topbar-telemetry">
      <div class="resources"><span class="credit-icon" aria-hidden="true">◆</span><strong id="credits">360</strong><span class="credit-label">CREDITS</span><span id="crystal-income" title="Crystal credits delivered in the last 60 seconds of game time">+0/min</span></div>
      <div class="population-status" aria-label="Unit population"><span class="population-label">UNITS</span><span id="population">4 / 60</span></div>
      <div class="match-clock"><span>TIME</span><span id="match-time" aria-label="Elapsed match time">00:00</span>${gameSpeedBadge()}</div>${survivalHud()}
      <div id="weather" class="weather" title="Rain slows every ground unit. Showers follow a fixed cycle, the same for both sides."></div>
      <span id="weather-announcement" class="weather-announcement" role="status" aria-atomic="true"></span>
      <div id="storm-status" class="storm-status" role="status" aria-label="Storm Beacons" hidden></div>
    </div>
    <div class="top-actions">${idleHarvestersButton()}<button id="help" class="icon-button" title="How to play" aria-label="How to play">?</button><button id="audio" class="icon-button" aria-pressed="true" aria-label="Toggle sound" title="Toggle sound">♪</button><button id="pause" class="small-button"${keyShortcuts("Space")}>Pause <kbd>SPACE</kbd></button></div>
  </header>
  <main class="command-layout">
    <section class="battlefield" aria-label="Battlefield">
      <div id="game" aria-label="Real-time strategy battlefield"></div>
      <div class="battlefield-info">
        <div class="map-heading"><span class="live-dot"></span><span><span id="map-name"></span><small id="map-details"></small><section class="objective"><span class="objective-icon" aria-hidden="true">◇</span><div><h2 id="objective-title">Break their command.</h2><p id="objective-detail">Destroy red HQ · Protect harvesters.</p></div></section></span></div>
        ${sandboxPanelMarkup()}
        ${nextStepsPanel()}
        ${eventFeedSection()}
      </div>
      <div class="battlefield-actions">
        <button id="return-to-results" class="small-button" type="button" title="Return to results (Escape)" hidden>Return to results</button>
        <button class="map-home" id="home"${keyShortcuts("H")} title="Select and focus headquarters (H)" disabled>⌖ <span>Headquarters</span> <kbd>H</kbd></button>
      </div>
      <div class="battlefield-alerts"><span id="base-blast-alert" role="status" aria-atomic="true"></span><span id="supply-alert" role="status" aria-atomic="true" aria-live="polite" data-state="" data-phase=""></span><span id="attack-alert" role="status" aria-atomic="true"></span></div>
      ${controlGroupBar()}
      ${tutorialCard()}
      ${replayBar()}
      <section id="paused-banner" class="paused-banner" aria-labelledby="pause-title" hidden>
        <h2 id="pause-title">Match paused</h2>
        <button id="pause-resume" class="primary-button pause-resume" type="button" aria-labelledby="pause-title pause-resume">Resume match</button>
        <p class="pause-shortcut">Press <kbd>Space</kbd> to resume</p>
        <div class="pause-actions">
          <button id="pause-settings" class="pause-card" type="button">Settings</button>
          <button id="pause-almanac" class="pause-card" type="button">Almanac</button>
          ${fullscreenButton("pause-fullscreen", "pause-card")}
          <div id="pause-restart-cluster" class="pause-restart-cluster">
            <button
              id="restart-match"
              class="pause-card pause-restart"
              type="button"
              title="Discard this match and start again (requires confirmation)"
            >
              Restart skirmish
            </button>
            <div class="pause-restart-followup" aria-live="polite">
              <button
                id="restart-nuke"
                class="pause-card pause-restart-nuke"
                type="button"
                hidden
                title="Cinematic restart · about 5 seconds (skirmish, armed only)"
              >
                Restart Nuke
              </button>
            </div>
            <div class="pause-lava-followup" aria-live="polite">
              <button
                id="restart-lava"
                class="pause-card pause-restart-lava"
                type="button"
                hidden
                title="Cinematic restart · about 6 seconds (skirmish, armed only)"
              >
                Restart Lava
              </button>
            </div>
            <div class="pause-tsunami-followup" aria-live="polite">
              <button
                id="restart-tsunami"
                class="pause-card pause-restart-tsunami"
                type="button"
                hidden
                title="Cinematic restart · about 6 seconds (skirmish, armed only)"
              >
                Restart Tsunami
              </button>
            </div>
          </div>
          <button id="pause-save" class="pause-card" type="button" title="Save this match and return to the main menu">Save and leave</button>
          <button id="pause-checkpoint" class="pause-card" type="button" title="Save this match to a slot and stay in it">Save</button>
          <button id="pause-menu" class="pause-card" type="button">Main menu</button>
        </div>
        <span id="restart-note" class="restart-note" role="status" aria-live="polite"></span>
      </section>
    </section>
    <aside class="sidebar" aria-label="Command panel">
      <button id="sheet-handle" class="small-button sheet-handle" type="button" aria-expanded="false">Command panel <span class="sheet-chevron" aria-hidden="true">▲</span></button>
      <div class="sidebar-header"><span class="eyebrow">BLUE COMMAND</span>${enemyHqStatusMarkup()}</div>
      <section class="selection-panel">
        <section id="tunnel-panel" aria-label="Tunnel routes and underground troops" hidden></section>
        <div class="selection-hero">
          <div class="portrait-wrap"><canvas id="portrait" hidden></canvas><span id="portrait-placeholder">⌖</span><span id="selection-terrain" class="terrain-badge" hidden></span><span class="portrait-team">BLUE</span></div>
          <div class="selection-info">
            <div class="selection-title"><h1 id="selection-title">Your forces</h1><span id="selection-upgrade" class="upgrade-badge" hidden></span><span id="selection-count">00</span></div>
            <div class="selection-health"><span id="health-label">NO SELECTION</span><span id="health-value">—</span></div>
            <div class="health-track"><span id="health-fill"></span></div>
            <div id="selection-shield" class="selection-health selection-shield" hidden><span id="shield-label">NO SHIELD</span><span id="shield-value">—</span></div>
            <div id="shield-track" class="health-track shield-track" hidden><span id="shield-fill"></span></div>
            <p id="selection-description">Select a unit on the battlefield, or return to your headquarters.</p>
            <label id="sniper-priority-control" hidden>Target priority <select id="sniper-priority"><option value="nearest">Nearest</option><option value="light">Light armor</option><option value="heavy">Heavy armor</option></select></label>
          </div>
        </div>
        ${damageStat()}
        ${classesStat()}
        <p id="selection-ability" class="selection-ability" hidden></p>
        <div class="order-actions"><div class="primary-unit-orders"><button id="attack-move"${keyShortcuts("E")}>Attack move <kbd>E</kbd></button><button id="patrol" aria-pressed="false">Patrol</button><button id="fall-back" type="button" disabled>Fall back</button></div><button id="stop"${keyShortcuts("X")}>Stop <kbd>X</kbd></button><button id="hold-position" aria-pressed="false"${keyShortcuts("Shift+X")} title="Hold position (Shift+X): stay anchored and fire only at enemies in range."><span>⚓ Hold</span> <kbd>⇧X</kbd></button><button id="deploy-line" aria-pressed="false"${keyShortcuts("L")} title="Deploy Line (L) or Right-Drag: spread selected units along a line."><span>⋯ Deploy Line</span> <kbd>L</kbd></button><button id="place-mine" hidden><span>Place mine</span><span>◆ ${MINE_COST}</span></button>${camouflageButton()}<button id="dig-trench" aria-pressed="false" hidden><span>Dig trench</span><span>◆ ${TRENCH_COST}</span></button><button id="fill-trench" aria-pressed="false" hidden>Fill trench</button>${buildingSelectionButtons()}${stormButton()}${returnCargoButton()}${rearmButton()}${unloadButton()}${clearObstacleButton()}${pontoonButton()}${unitUpgradeButtons()}${sellButton()}${ambushButtons()}<button id="freeze-shot" aria-pressed="false" hidden>Freeze Shot</button></div><p id="ambush-status" class="ambush-status" role="status" hidden></p>
      </section>
      <section class="production-panel">
        <div class="section-heading"><h2 id="production-title">Base production</h2><span id="production-active-tab" class="production-active-tab">Infantry</span><div class="production-heading-actions">${tunnelMarkup()}<div class="batch-toggle" role="group" aria-label="Production batch size"><button id="batch-1" type="button" class="batch-choice active" aria-pressed="true" title="Queue 1 unit per click">×1</button><button id="batch-5" type="button" class="batch-choice" aria-pressed="false" title="Queue up to 5 units per click (or Shift+click anytime)">×5</button></div></div></div>
        ${productionButtons()}
        <div class="queue-heading"><span>PRODUCTION QUEUE</span><button type="button" class="queue-view-toggle" id="queue-individual" aria-pressed="false" hidden>Show individual orders</button><span id="queue-count">0 / 5</span></div>
        <div id="queue" class="queue"><p class="empty-queue">Queue a unit to reinforce your base.</p></div>
      </section>
      <div class="army-actions-row">
        <button id="select-army" class="army-button"${keyShortcuts(SELECT_ARMY_SHORTCUT)} aria-label="Select combat units" title="Select combat units (${SELECT_ARMY_SHORTCUT})">Combat <kbd>${SELECT_ARMY_SHORTCUT}</kbd><span id="army-count">03</span></button>
        <button id="select-idle-combat" class="army-button" type="button"${keyShortcuts(`Shift+${SELECT_ARMY_SHORTCUT}`)} disabled aria-label="Select idle combat units" title="Select idle combat units (Shift+G)">Idle combat <kbd>⇧G</kbd><span id="idle-combat-count">00</span></button>
        <details id="quick-select-options">
          <summary class="army-button" aria-label="More selection options" title="More selection options"></summary>
          <button id="select-damaged-combat" class="army-button" type="button" disabled>Select damaged combat units <span id="damaged-combat-count">00</span></button>
        </details>
      </div>
      <div class="minimap-panel">${tacticalMarkerMarkup()}<div class="camera-guide">WASD <span>Pan</span> · ALT+DRAG / HAND <span>Pan</span> · SCROLL <span>Zoom</span></div><div class="minimap-dock"><canvas id="minimap" class="minimap" role="img" aria-label="Minimap of the battlefield; ground you cannot see is covered, or washed out with live sight. Click or drag to move the camera."></canvas>${cameraControlsMarkup()}</div></div>
    </aside>
    ${sidebarDivider()}
  </main>
  <footer class="statusbar"><div><span class="status-dot"></span><span id="message" role="status">Ready to take the field.</span></div><button id="toggle-control-hint" type="button" aria-controls="control-hint" aria-expanded="true" hidden>Hide control hint</button></footer>
  ${mainMenu()}
  ${leaveMatchConfirmationDialog()}
  ${resultScreen()}
  ${helpDialog()}
  ${settingsDialog()}
  ${saveSlotsDialog()}
  ${replaceSaveDialog()}
  ${deleteSaveDialog()}
  ${almanacDialog()}
  ${laboratoryDialog()}
  <div id="restart-flash" class="restart-flash restart-flash--hidden" aria-hidden="true"></div>
  <div id="restart-nuke-layer" class="restart-nuke-layer restart-nuke--hidden" aria-hidden="true">
    <div id="restart-nuke-warhead" class="restart-nuke-warhead" hidden aria-hidden="true">
      <img
        class="restart-nuke-sprite"
        src="/restart-nuke.png"
        width="96"
        height="120"
        alt=""
        draggable="false"
      />
    </div>
    <div id="restart-nuke-flash" class="restart-nuke-flash"></div>
  </div>
  <div id="restart-lava-layer" class="restart-lava-layer restart-lava--hidden" aria-hidden="true">
    <div id="restart-lava-spread" class="restart-lava-spread"></div>
    <div id="restart-lava-wash" class="restart-lava-wash"></div>
  </div>
  <div id="restart-tsunami-layer" class="restart-tsunami-layer restart-tsunami--hidden" aria-hidden="true">
    <div id="restart-tsunami-clip" class="restart-tsunami-clip">
      <div id="restart-tsunami-stage" class="restart-tsunami-stage" aria-hidden="true">
        <div class="restart-tsunami-pair" data-cols="1-2">
          <div class="restart-tsunami-pair-face restart-tsunami-pair-face--a"></div>
          <div class="restart-tsunami-pair-face restart-tsunami-pair-face--b"></div>
        </div>
        <div class="restart-tsunami-pair" data-cols="3-4">
          <div class="restart-tsunami-pair-face restart-tsunami-pair-face--a"></div>
          <div class="restart-tsunami-pair-face restart-tsunami-pair-face--b"></div>
        </div>
        <div class="restart-tsunami-pair" data-cols="5-6">
          <div class="restart-tsunami-pair-face restart-tsunami-pair-face--a"></div>
          <div class="restart-tsunami-pair-face restart-tsunami-pair-face--b"></div>
        </div>
        <div class="restart-tsunami-pair" data-cols="7-8">
          <div class="restart-tsunami-pair-face restart-tsunami-pair-face--a"></div>
          <div class="restart-tsunami-pair-face restart-tsunami-pair-face--b"></div>
        </div>
      </div>
    </div>
    <div id="restart-tsunami-wash" class="restart-tsunami-wash"></div>
  </div>
`;
}
