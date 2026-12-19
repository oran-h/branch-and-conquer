import Phaser from "phaser";
import { isDifficulty, type Difficulty, type OpeningKind } from "@bac/shared";
import {
  createGame,
  createLaboratory,
  createSandbox,
  isSandboxOpponentSetting,
  validateLaboratorySetup,
} from "@bac/simulation";
import type {
  GameMode,
  GameState,
  LaboratorySetup,
  SandboxOpponentSetting,
} from "@bac/shared";
import { createTutorialGame, Tutorial } from "@bac/computer-ai";
import { DEFAULT_BATTLEFIELD, NAVAL_BATTLEFIELD } from "@bac/content";
import { BattlefieldRenderer } from "../rendering/BattlefieldRenderer";
import { BattlefieldInput } from "../input/BattlefieldInput";
import { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { cancelAmbushTargeting } from "../input/ambush";
import * as selection from "../input/selection";
import {
  clearControlGroups,
  restoreControlGroups,
} from "../input/control-groups";
import type { SavedControlGroups } from "../saved-game";
import { goToHeadquarters } from "../input/view-return";
import { usesArrowKeys } from "../input/focused-control";
import { sound } from "../audio";
import { MatchAudio } from "../soundscape/match-audio";
import { MatchLoop, type StepResult } from "./MatchLoop";
import { resetSelection, view } from "./session";
import { tacticalMarkers } from "./tactical-markers";
import { matchSeed } from "./match-seed";
import { GAME_SPEED_FACTORS, settings } from "../settings";
import { preloadSurface } from "../art/battlefield-surface";
import { preloadSheets } from "../art/units3d";
import { preloadStrongpoint } from "../art/strongpoint";
import { resetDiagnostics } from "../diagnostics";
import { crashGuard } from "../crash/crash-guard";
import { resetPanelScroll } from "../ui/panel-scroll";
import { BUILD_INFO } from "../build-info";
import { ReplayPlayback } from "../replay/playback";
import { matchRecorder, type ReplayRecord } from "../replay/record";
import { WORLD_TO_SCREEN } from "../rendering/metrics";
import {
  resetEventFeedDisclosure,
  resetEventHistoryFilter,
} from "../ui/event-feed-panel";
import { resetUnitTypeFilter } from "../ui/unit-type-filter";
import type {
  BattlefieldId,
  Point,
  StrategicObjectivesSetting,
} from "@bac/shared";
export class BattleScene extends Phaser.Scene {
  private markReady!: () => void;
  readonly ready = new Promise<void>((resolve) => {
    this.markReady = resolve;
  });
  private battlefieldRenderer!: BattlefieldRenderer;
  private controls!: BattlefieldInput;
  private cameraController!: BattlefieldCamera;
  private readonly loop = new MatchLoop();
  private readonly audio = new MatchAudio();
  /** The current match type; Play again repeats it. */
  private mode: GameMode | "tutorial" = "skirmish";
  /** The squads of the combat laboratory fight; Rerun plays them again (#629). */
  private laboratorySetup: LaboratorySetup | null = null;
  /**
   * The main menu's fog-of-war choice (#358) for the next match. It is kept
   * apart from the waiting match's state: the sight rule decides fields that
   * `createGame` sets up (territory memory), so a match is created under the
   * choice rather than switched to it.
   */
  private liveSightChoice = false;
  private objectivesChoice: StrategicObjectivesSetting = "recommended";
  private lastObjectivesChoice: StrategicObjectivesSetting = "recommended";
  /** The settings dialog, looked up once rather than on every frame. */
  private settingsDialog: HTMLDialogElement | null = null;
  constructor() {
    super("battlefield");
  }
  preload(): void {
    preloadSheets(this);
    preloadStrongpoint(this);
    preloadSurface(this);
  }
  create(): void {
    const visibility = () => {
      if (document.hidden) this.audio.suspend();
    };
    document.addEventListener("visibilitychange", visibility);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      document.removeEventListener("visibilitychange", visibility);
      this.audio.reset();
    });
    this.battlefieldRenderer = new BattlefieldRenderer(this);
    this.cameraController = new BattlefieldCamera(this);
    this.cameraController.reset();
    this.scale.on("resize", () => this.cameraController.resize());
    this.controls = new BattlefieldInput(this, this.cameraController, (id) =>
      this.battlefieldRenderer.entities.spriteFor(id),
    );
    this.loop.onReplayJump = () => this.battlefieldRenderer.reset();
    this.markReady();
  }
  /**
   * Opens the replay of the finished match on screen. The finished match is
   * kept aside and shown again when the replay is closed. Returns false when
   * there is no finished, recorded match to watch.
   */
  startReplay(): boolean {
    const record = matchRecorder.record();
    if (!record || view.replay || view.state.outcome === "playing")
      return false;
    const playback = new ReplayPlayback(record, view.state);
    view.replay = playback;
    view.state = playback.state;
    // Paused keeps every order control refusing, as it does in a paused match.
    view.paused = true;
    this.enterOrLeaveReplay(
      "Replay: watch the match again; orders are disabled.",
    );
    return true;
  }
  /**
   * Opens a replay read from a file (#740) over the main menu. `record` must
   * already have passed `parseReplayFile`. Nothing is recorded, saved or
   * counted toward personal bests: the viewer is the same one as above, and
   * closing it returns to the main menu.
   */
  startFileReplay(record: ReplayRecord): boolean {
    if (view.replay || view.started) return false;
    const playback = new ReplayPlayback(record, view.state, "file");
    view.replay = playback;
    view.state = playback.state;
    view.started = true;
    view.paused = true;
    this.enterOrLeaveReplay(
      "Replay file, unverified until its end: orders are disabled.",
    );
    return true;
  }
  /** Closes the replay and shows the finished match and its results again. */
  stopReplay(): void {
    const playback = view.replay;
    if (!playback) return;
    view.replay = null;
    view.state = playback.live;
    view.paused = false;
    this.enterOrLeaveReplay("Match finished.");
  }
  /** Jumps the replay to a tick; the match loop gets there over some frames. */
  seekReplay(tick: number): void {
    view.replay?.seek(tick);
  }
  private enterOrLeaveReplay(message: string): void {
    resetSelection();
    clearControlGroups();
    resetUnitTypeFilter();
    view.attackMode = false;
    view.patrolMode = false;
    view.inspectingResult = false;
    view.message = message;
    this.loop.clearDisplayState();
    this.controls.reset();
    this.battlefieldRenderer.reset();
    this.cameraController.reset();
  }
  get camera(): BattlefieldCamera {
    return this.cameraController;
  }
  focusHeadquarters(): void {
    this.cameraController.focusHeadquarters();
  }
  /** Flashes an order ping on the battlefield at the given simulation coordinates. */
  markOrder(destination: Point): void {
    if (!this.controls) return;
    this.controls.marker = {
      x: destination.x * WORLD_TO_SCREEN,
      y: destination.y * WORLD_TO_SCREEN,
      tick: view.state.tick,
    };
  }
  selectedUnits() {
    return selection.selectedUnits();
  }
  stopSelected(): void {
    cancelAmbushTargeting();
    selection.stopSelected();
  }
  selectArmy(): void {
    selection.selectArmy();
  }
  selectHeadquarters(): void {
    goToHeadquarters(this.cameraController);
  }
  /** Development test hook: advances the match by exact ticks. */
  stepTicks(count: number): StepResult {
    return this.loop.stepTicks(count);
  }
  /** How red starts in the next Sandbox (#725); Restart keeps this choice. */
  private sandboxOpponent: SandboxOpponentSetting = "passive";
  setSandboxOpponent(opponent: SandboxOpponentSetting): void {
    if (!isSandboxOpponentSetting(opponent))
      throw new RangeError("Unsupported Sandbox opponent");
    this.sandboxOpponent = opponent;
  }
  /** Sets the match difficulty before a skirmish begins. */
  setDifficulty(difficulty: Difficulty): void {
    if (view.started) return;
    if (!isDifficulty(difficulty))
      throw new RangeError("Unsupported opponent difficulty");
    view.state.difficulty = difficulty;
  }
  /**
   * Chooses live sight (#358) or Classic fog for the next match, before it
   * begins. `start` creates the match under this choice; it is then part of
   * the match state, so it holds for both players and in snapshots.
   */
  setLiveSight(live: boolean): void {
    if (view.started) return;
    this.liveSightChoice = live;
  }
  /** The fog-of-war choice for the next match, as the main menu shows it. */
  get liveSight(): boolean {
    return this.liveSightChoice;
  }
  setObjectivesSetting(setting: StrategicObjectivesSetting): void {
    if (view.started) return;
    this.objectivesChoice = setting;
  }
  get objectivesSetting(): StrategicObjectivesSetting {
    return this.objectivesChoice;
  }
  /** The guided first match in progress, or null in a skirmish (#182). */
  get tutorial(): Tutorial | null {
    return this.loop.tutorial;
  }
  /** Whether the tutorial holds the battlefield still for an order. */
  get holding(): boolean {
    return this.loop.holding;
  }
  continueTutorial(): void {
    this.loop.continueTutorial();
  }
  /**
   * Starts the guided first match from the main menu. The tutorial always
   * plays on the default battlefield, so every new player gets the same
   * lesson; restarting it stays there.
   */
  startTutorial(): void {
    this.mode = "tutorial";
    this.reset(DEFAULT_BATTLEFIELD);
    this.start();
    view.message = "Tutorial: follow the card to learn the basics.";
  }
  /**
   * Starts a combat laboratory fight (#629) between the two squads of
   * `setup`. Both squads play themselves; Play again (Rerun) starts the
   * identical fight from the same setup.
   */
  startLaboratory(setup: LaboratorySetup): void {
    this.laboratorySetup = validateLaboratorySetup(setup);
    this.mode = "laboratory";
    this.reset(DEFAULT_BATTLEFIELD);
    this.start();
  }
  /** Leaves the tutorial for a new, ordinary skirmish on `battlefield`. */
  startSkirmish(battlefield: BattlefieldId = DEFAULT_BATTLEFIELD): void {
    this.mode = "skirmish";
    this.reset(battlefield);
    this.start();
  }
  /**
   * Starts a match. `mode` switches between a skirmish and Survival (#230);
   * leaving it out keeps the current mode, so Play again repeats it.
   * For `"random"` maps, `seed` pins the generated battlefield deterministically.
   */
  start(
    battlefield?: BattlefieldId,
    mode?: GameMode,
    seed?: number,
    opening?: OpeningKind,
  ): void {
    if (mode === "naval") battlefield = NAVAL_BATTLEFIELD;
    else if (mode && view.state.mode === "naval")
      battlefield ??= DEFAULT_BATTLEFIELD;
    const active = view.state.map.id ?? DEFAULT_BATTLEFIELD;
    const next = battlefield ?? active;
    const modeChanged = mode !== undefined && mode !== this.mode;
    const seedChanged =
      next === "random" && seed !== undefined && seed >>> 0 !== view.state.seed;
    const chosenOpening = opening ?? view.state.opening ?? "standard";
    const openingChanged = chosenOpening !== (view.state.opening ?? "standard");
    // The tutorial and the laboratory always play under Classic fog.
    const sightChanged =
      this.mode !== "tutorial" &&
      this.mode !== "laboratory" &&
      this.liveSightChoice !== (view.state.liveSight === true);
    const objectivesChanged =
      this.mode !== "tutorial" &&
      this.mode !== "laboratory" &&
      this.objectivesChoice !== this.lastObjectivesChoice;
    if (
      modeChanged ||
      next !== active ||
      seedChanged ||
      openingChanged ||
      sightChanged ||
      objectivesChanged
    ) {
      if (mode) this.mode = mode;
      this.reset(
        next,
        next === "random" ? seed : undefined,
        undefined,
        chosenOpening,
      );
    }
    view.started = true;
    view.paused = false;
    // Phone mode: the camera was framed when the scene was created, before the
    // player may have switched the mode or turned the phone. Frame the
    // headquarters again for the layout the match starts in.
    if (settings().phoneMode) this.cameraController.reset();
    // Here, not in reset(): keyboard focus can still scroll the panel behind
    // the main menu after the menu has reset the match.
    resetPanelScroll();
    // The tutorial's start is scripted, so only real matches can be replayed.
    // A laboratory fight is replayed by Rerun from its setup instead.
    // A Sandbox is practice only (#725) and is never recorded.
    matchRecorder.begin(
      view.state,
      this.mode !== "tutorial" &&
        this.mode !== "laboratory" &&
        this.mode !== "sandbox",
      BUILD_INFO.revision,
    );
    view.message =
      this.mode === "survival"
        ? "Survival: build up your defenses. The first wave arrives in one minute."
        : this.mode === "naval"
          ? "Naval Warfare · Select HQ to build a coastal Port. Select the finished Port to train Gunboats. Destroy red headquarters."
          : this.mode === "laboratory"
            ? "Combat laboratory: both squads fight on their own. Watch the engagement."
            : this.mode === "sandbox"
              ? "Sandbox: practice freely. Change the opponent and credits in the Sandbox panel."
              : "Harvest. Reinforce. Destroy the enemy headquarters.";
    sound("order");
  }
  restart(): void {
    const active = view.state.map.id ?? DEFAULT_BATTLEFIELD;
    const seed =
      this.mode !== "tutorial" && active === "random"
        ? view.state.seed
        : undefined;
    this.reset(active, seed);
    this.start(active, undefined, seed);
  }
  /** Discards the current match and waits on the main menu. */
  returnToMenu(): void {
    this.mode = "skirmish";
    this.laboratorySetup = null;
    const active =
      view.state.mode === "naval"
        ? DEFAULT_BATTLEFIELD
        : (view.state.map.id ?? DEFAULT_BATTLEFIELD);
    const seed = active === "random" ? view.state.seed : undefined;
    this.reset(active, seed, undefined, "standard");
    view.started = false;
    view.message = "Ready to take the field.";
  }
  /**
   * Continues a saved match (#147). `state` must already have passed
   * `parseSavedGame`. The match resumes paused; selection, camera, transient
   * group-press timing and presentation state start fresh, while saved
   * control-group memberships are restored when present (#852).
   */
  loadSaved(state: GameState, controlGroups?: SavedControlGroups): void {
    this.mode = state.mode ?? "skirmish";
    // Play again and the main menu keep the loaded match's fog rule.
    this.liveSightChoice = state.liveSight === true;
    this.reset(state.map.id ?? DEFAULT_BATTLEFIELD, undefined, state);
    if (controlGroups) restoreControlGroups(controlGroups);
    view.started = true;
    view.paused = true;
    view.resumedFromSave = true;
    resetPanelScroll();
    view.message = "Saved match loaded. Press Space to resume.";
    sound("order");
  }
  private reset(
    battlefield = view.state.map.id ?? DEFAULT_BATTLEFIELD,
    seed?: number,
    loaded?: GameState,
    opening: OpeningKind = view.state.opening ?? "standard",
  ): void {
    const difficulty = view.state.difficulty,
      liveSight = this.liveSightChoice;
    view.replay = null;
    // A new match, including one loaded from the save slot, has no recording
    // of the previous one; `start` begins a new one for matches that can be.
    matchRecorder.clear();
    view.inspectingResult = false;
    view.resumedFromSave = false;
    // A tutorial-origin run never counts as an ordinary skirmish.
    view.practice = this.mode === "tutorial";
    // The tutorial keeps createGame's fixed seed, so every new player gets
    // the same lesson; a skirmish or Survival gets an explicit random-map seed
    // or a fresh (or URL) match seed.
    view.state =
      loaded ??
      (this.mode === "tutorial"
        ? createTutorialGame(battlefield)
        : this.mode === "laboratory" && this.laboratorySetup
          ? createLaboratory(this.laboratorySetup)
          : this.mode === "sandbox"
            ? createSandbox({
                seed:
                  battlefield === "random" && seed !== undefined
                    ? seed
                    : matchSeed(),
                battlefield,
                opponent: this.sandboxOpponent,
                objectives: this.objectivesChoice,
              })
            : createGame(
                battlefield === "random" && seed !== undefined
                  ? seed
                  : matchSeed(),
                battlefield,
                this.mode,
                difficulty,
                this.mode === "skirmish" ? opening : "standard",
                liveSight,
                this.objectivesChoice,
              ));
    this.lastObjectivesChoice = this.objectivesChoice;
    resetSelection();
    tacticalMarkers.reset();
    clearControlGroups();
    view.paused = false;
    view.attackMode = false;
    view.patrolMode = false;
    this.audio.reset();
    this.loop.reset(this.mode === "tutorial" ? new Tutorial(view.state) : null);
    resetEventFeedDisclosure();
    resetEventHistoryFilter();
    resetUnitTypeFilter();
    resetDiagnostics();
    this.controls.reset();
    this.battlefieldRenderer.reset();
    this.cameraController.reset();
  }
  /**
   * Phaser requests its next frame only after this one returns, so an error
   * escaping here would stop the game for good on a still picture (#793).
   * Record it instead and hold the match still; the crash dialog takes over.
   */
  update(time: number, delta: number): void {
    if (crashGuard.crashed) return;
    try {
      if (this.failNextFrame) {
        this.failNextFrame = false;
        throw new Error("Test crash requested by a browser test");
      }
      this.updateFrame(time, delta);
    } catch (error) {
      crashGuard.record(error, "match loop", view.state.tick);
      console.error("[crash] The match stopped:", error);
    }
  }
  /** Development test hook: the next frame throws, as a real defect would. */
  crashNextFrame(): void {
    this.failNextFrame = true;
  }
  private failNextFrame = false;
  private updateFrame(_time: number, delta: number): void {
    this.audio.update({
      started: view.started,
      paused: view.paused,
      outcome: view.state.outcome,
      settingsOpen: (this.settingsDialog ??=
        document.querySelector<HTMLDialogElement>("#settings-dialog"))?.open,
    });
    this.cameraController?.remember();
    if (
      !this.battlefieldRenderer ||
      !this.loop.advance(delta, GAME_SPEED_FACTORS[settings().gameSpeed])
    )
      return;
    if (
      view.inspectingResult ||
      view.replay ||
      (view.started && !view.paused && view.state.outcome === "playing")
    )
      this.cameraController.pan(
        this.controls.keys,
        delta,
        !usesArrowKeys(document.activeElement),
        this.controls.edgePanVector(),
      );
    this.cameraController.updateFollow();
    this.controls.updatePlacement();
    this.battlefieldRenderer.render(
      this.loop.previousPositions,
      this.loop.interpolation,
      this.controls,
    );
  }
}
