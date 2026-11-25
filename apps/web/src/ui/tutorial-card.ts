import {
  ORDINARY_CREDITS,
  TUTORIAL_KINDS,
  TUTORIAL_STEPS,
  type Tutorial,
  type TutorialStep,
} from "@bac/computer-ai";
import { PRODUCTION_SHORTCUTS } from "../input/action-shortcuts";
import { BATTLEFIELDS, DEFAULT_BATTLEFIELD, DEFINITIONS } from "@bac/content";
import { headquarters } from "@bac/simulation";
import type { BattlefieldId, Point } from "@bac/shared";
import { WORLD_TO_SCREEN } from "../rendering/metrics";
import type { BattleScene } from "../game/BattleScene";
import { view } from "../game/session";
import { $ } from "./dom";
import { openPausingDialog } from "./settings-dialog";
import { TutorialCommandCue } from "./tutorial-command-cue";

interface StepText {
  /** Short name in the checklist. */
  label: string;
  title: string;
  /** Why this matters, in one line. */
  why: string;
  /** How to do it; may contain <kbd> and <b>. */
  how: string;
  /** Shown while the order runs to its result. */
  running: string;
}

const name = (kind: keyof typeof DEFINITIONS) => DEFINITIONS[kind].name;
const HARVESTER = name(TUTORIAL_KINDS.harvester),
  UNIT = name(TUTORIAL_KINDS.unit),
  BUILDING = name(TUTORIAL_KINDS.building);
// Selecting the headquarters is a click: its key only moves the camera.
const SELECT_HQ = "Click your headquarters";
const TRAIN_KEY = PRODUCTION_SHORTCUTS[TUTORIAL_KINDS.unit];

/**
 * What each tutorial step says. Names, prices and keys come from the same
 * content and shortcut definitions as the game's own buttons, so the text
 * follows when they change; steps complete from the game state (#182).
 */
export const TUTORIAL_TEXT: Record<TutorialStep, StepText> = {
  gather: {
    label: "Gather crystals",
    title: "Gather crystals",
    why: `Crystals are credits. Everything you build is paid for by your ${HARVESTER}.`,
    how: `Click your <b>${HARVESTER}</b> beside your base, then <b>right-click the green crystals</b>.`,
    running: `Your ${HARVESTER} is collecting. Watch it bring the load home.`,
  },
  train: {
    label: `Train a ${UNIT}`,
    title: `Train a ${UNIT}`,
    why: `Your headquarters trains your army. The ${UNIT} is its basic fighter.`,
    how: `${SELECT_HQ}, then click <b>${UNIT}</b> under Base production${TRAIN_KEY ? ` or press <kbd>${TRAIN_KEY}</kbd>` : ""}.`,
    running: `Training, sped up for the tutorial. The ${UNIT} will walk out of your base.`,
  },
  build: {
    label: `Build a ${BUILDING}`,
    title: `Build a ${BUILDING}`,
    why: `A ${BUILDING} guards your base on its own, even while your army is away.`,
    how: `${SELECT_HQ}, click <b>Build ${BUILDING}</b>, then click open ground inside the ring.`,
    running: `Construction under way, sped up for the tutorial. The ${BUILDING} works once it is finished.`,
  },
  scout: {
    label: "Scout the dark",
    title: "Scout the dark",
    why: "Dark ground is unexplored. You only see enemies where you have been.",
    how: "<b>Drag a box</b> around your fighters, then <b>right-click the dark ground</b>.",
    running: "Scouting… new ground lights up as your units arrive.",
  },
  attack: {
    label: "Attack an enemy",
    title: "Attack the enemy",
    why: "An enemy fighter has come to look for you. Deal with it as a group.",
    how: "<b>Drag a box</b> around your fighters, then <b>right-click the red enemy</b>.",
    running: "Engaging! Units in range keep firing until it falls.",
  },
  airstrike: {
    label: "Call an airstrike",
    title: "Call an airstrike",
    why: "An airstrike hits anywhere on the map, even ground you can't see.",
    how: `${SELECT_HQ}, click <b>Airstrike</b>, then click open ground <b>away from your own units</b>: missiles hit friend and foe alike.`,
    running: "Plane inbound… missiles land in a row of three tiles.",
  },
};

/** The enemy walking out before the attack step's card appears. */
const APPROACHING = "An enemy is approaching…";

export function tutorialCard(): string {
  return `<section id="tutorial-card" class="tutorial-card" aria-label="Tutorial" hidden>
    <div id="tutorial-step-view">
      <div class="tutorial-meta"><span class="eyebrow" id="tutorial-progress">STEP 1 OF ${TUTORIAL_STEPS.length}</span><span id="tutorial-status" class="tutorial-status"></span></div>
      <p id="tutorial-intro" class="tutorial-intro" hidden>This is a safe place for learning, where you have infinite money and time to set up.</p>
      <h2 id="tutorial-title" aria-live="polite"></h2>
      <p id="tutorial-why" class="tutorial-why"></p>
      <p id="tutorial-how" class="tutorial-how"></p>
      <ol id="tutorial-checklist" class="tutorial-checklist">${TUTORIAL_STEPS.map(
        (step, i) =>
          `<li data-step="${step}"><span class="tutorial-mark" aria-hidden="true">${i + 1}</span>${TUTORIAL_TEXT[step].label}</li>`,
      ).join("")}</ol>
    </div>
    <div id="tutorial-done-view" hidden>
      <span class="eyebrow">TUTORIAL COMPLETE</span>
      <h2>You're ready, commander.</h2>
      <p class="tutorial-why">You gathered, trained, built, scouted, fought and called in an airstrike. <b>From now on it's a real match:</b> your credits are back to the normal ◆ ${ORDINARY_CREDITS}, and the enemy trains an army and comes for your base. Destroy the red headquarters to win.</p>
      <div class="tutorial-actions"><button id="tutorial-continue" class="primary-button">Keep playing this match <span>↗</span></button><button id="tutorial-skirmish" class="secondary-button">Start a fresh skirmish</button><button id="tutorial-manual" class="text-button">Field manual: every control</button></div>
    </div>
    <button id="tutorial-end" class="text-button tutorial-end">End tutorial</button>
  </section>`;
}

/** Keeps the tutorial card in step with the guided match. */
export class TutorialCard {
  private readonly commandCue = new TutorialCommandCue();
  // Per-run presentation state, reset whenever a new tutorial run starts.
  private run: Tutorial | null = null;
  private dismissed = false;
  private shown: string | null = null;
  private framed: string | null = null;

  constructor(
    private readonly battle: BattleScene,
    endTutorial: () => void,
  ) {
    $("tutorial-end").addEventListener("click", endTutorial);
    // A fresh skirmish on the battlefield chosen in the main menu.
    $("tutorial-skirmish").addEventListener("click", () => {
      const choice = $<HTMLSelectElement>("battlefield-choice").value;
      this.battle.startSkirmish(
        Object.hasOwn(BATTLEFIELDS, choice)
          ? (choice as BattlefieldId)
          : DEFAULT_BATTLEFIELD,
      );
    });
    $("tutorial-continue").addEventListener("click", () => {
      this.battle.continueTutorial();
      this.dismissed = true;
      this.update();
    });
    $("tutorial-manual").addEventListener("click", () =>
      openPausingDialog("help-dialog"),
    );
  }

  update(): void {
    const tutorial = this.battle.tutorial;
    const card = $("tutorial-card");
    this.showCredits(tutorial !== null && tutorial.step !== null);
    // A restart replaces the director: the new run starts with a fresh card,
    // so a completion card dismissed in an earlier run shows again.
    if (tutorial !== this.run) {
      this.commandCue.update(null, false);
      this.run = tutorial;
      this.dismissed = false;
      this.shown = null;
      this.framed = null;
    }
    card.hidden =
      !tutorial ||
      !view.started ||
      view.state.outcome !== "playing" ||
      (tutorial.step === null && this.dismissed);
    if (!tutorial || card.hidden) {
      this.commandCue.update(null, false);
      return;
    }

    const step = tutorial.step;
    this.commandCue.update(step, step !== null && this.battle.holding);
    $("tutorial-step-view").hidden = step === null;
    $("tutorial-done-view").hidden = step !== null;
    $("tutorial-end").hidden = step === null;
    if (step === null) {
      if (this.shown !== "done") $("tutorial-continue").focus();
      this.shown = "done";
      return;
    }

    $("tutorial-intro").hidden = tutorial.completed > 0;
    const waiting = this.battle.holding;
    // Once per card, bring what the step is about into view beside the card.
    if (waiting && this.framed !== step) {
      this.framed = step;
      const subject = this.subject(step);
      if (subject) this.frame(subject);
    }
    const approaching = step === "attack" && !waiting && !tutorial.running;
    const text = TUTORIAL_TEXT[step];
    if (this.shown !== step) {
      this.shown = step;
      $("tutorial-title").textContent = text.title;
      $("tutorial-why").textContent = text.why;
      $("tutorial-progress").textContent =
        `STEP ${tutorial.completed + 1} OF ${TUTORIAL_STEPS.length}`;
      card.classList.remove("tutorial-advanced");
      void card.offsetWidth;
      card.classList.add("tutorial-advanced");
    }
    // Not possible yet (no credits, a cooldown, no unit): time runs until it is.
    const blocked =
      waiting || tutorial.running ? null : tutorial.blocked(view.state);
    const how = $("tutorial-how");
    if (blocked) how.textContent = `${blocked} Time runs until you can.`;
    else
      how.innerHTML = approaching
        ? APPROACHING
        : waiting
          ? text.how
          : text.running;
    const status = $("tutorial-status");
    status.textContent = waiting
      ? "YOUR MOVE"
      : blocked
        ? "NOT YET"
        : "IN PROGRESS";
    card.dataset.waiting = String(waiting);
    for (const item of $("tutorial-checklist").querySelectorAll<HTMLElement>(
      "li",
    )) {
      const index = TUTORIAL_STEPS.indexOf(item.dataset.step as TutorialStep);
      item.dataset.state =
        index < tutorial.completed
          ? "done"
          : index === tutorial.completed
            ? "current"
            : "todo";
    }
  }

  /** Where a step's subject is, in simulation units. */
  private subject(step: TutorialStep): Point | null {
    const state = view.state;
    const own = state.entities.filter((e) => e.owner === 0);
    const fighters = own.filter(
      (e) => DEFINITIONS[e.kind].behavior === "combat",
    );
    const middle = (points: Point[]): Point | null =>
      points.length
        ? {
            x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
            y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
          }
        : null;
    switch (step) {
      case "gather":
        return middle(own.filter((e) => e.kind === "harvester"));
      case "scout":
        return middle(fighters);
      case "attack": {
        const walker = state.entities.find(
          (e) => e.id === this.battle.tutorial?.walker,
        );
        const army = middle(fighters);
        return walker && army ? middle([walker, army]) : (walker ?? army);
      }
      default:
        return headquarters(state, 0) ?? null;
    }
  }

  /** Centres the camera on `point` within the battlefield left of the card. */
  private frame(point: Point): void {
    const camera = this.battle.camera;
    const zoom = $("game").clientWidth / camera.visibleArea().width;
    const covered = $("tutorial-card").offsetWidth + 22;
    camera.centerOnScreenPoint({
      x: point.x * WORLD_TO_SCREEN + covered / 2 / zoom,
      y: point.y * WORLD_TO_SCREEN,
    });
  }

  /**
   * While the tutorial runs, the top bar shows its money as unlimited (the
   * command panel's own update writes the number just before this one).
   */
  private showCredits(unlimited: boolean): void {
    const label = $("credits").nextElementSibling;
    if (unlimited) $("credits").textContent = "Unlimited";
    if (label) label.textContent = unlimited ? "TUTORIAL CREDITS" : "CREDITS";
  }
}
