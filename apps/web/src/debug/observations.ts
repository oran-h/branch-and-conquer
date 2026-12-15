import type { BattleScene } from "../game/BattleScene";
import type { StepResult } from "../game/MatchLoop";
import { eventFeed, type FeedLine } from "../game/event-feed";
import { view } from "../game/session";
import { drawnAirstrikeAim } from "../rendering/airstrikes";
import { drawnDamage, type DrawnDamage } from "../rendering/damage";
import { drawnSmoke, type DrawnSmoke } from "../rendering/smoke";
import { drawnPins, type DrawnPin } from "../rendering/pins";
import { drawnHulls, type DrawnHull } from "../rendering/hull-markers";
import {
  drawnSmokeScreens,
  type DrawnSmokeScreen,
} from "../rendering/smoke-screens";
import { drawnIronCurtainAim } from "../rendering/iron-curtain";
import {
  drawnIronCurtainPreview,
  drawnIronCurtains,
  type DrawnIronCurtain,
} from "../rendering/iron-curtain-tint";
import { drawnSightPreview } from "../rendering/buildings";
import { drawnExtractorClaim } from "../rendering/buildings";
import { $ } from "../ui/dom";
import { damagePontoon } from "../../../../packages/simulation/src/systems/pontoons";
import { TILE_PIXELS } from "../rendering/metrics";
import { pontoonPreviewAtHover } from "../input/pontoon";
import { versionWatch } from "../ui/version-notice";
declare global {
  interface Window {
    __BAC__?: {
      snapshot: () => { state: typeof view.state; selected: number[] };
      screenPoint: (id: number) => { x: number; y: number } | null;
      screenTile: (tileX: number, tileY: number) => { x: number; y: number };
      damagePontoonForTest: (id: number, amount: number) => void;
      pontoonAim: () => ReturnType<typeof pontoonPreviewAtHover>;
      /** Whether the current camera transform has completed a rendered frame. */
      viewDrawn: () => boolean;
      /**
       * Advances the match by exactly `ticks` simulation ticks through the
       * normal per-tick path (opponent commands, validation, systems). For
       * browser tests only; development builds only.
       */
      advance: (ticks: number) => StepResult;
      /**
       * Makes the next battle frame throw, as a defect would, to exercise the
       * crash screen (#793). For browser tests only; development builds only.
       */
      crashNextFrame: () => void;
      /**
       * Checks for a newer live build now, without the usual one-minute and
       * five-minute spacing (#816). For browser tests only.
       */
      checkVersion: () => Promise<void>;
      /** The event-feed lines on show now, newest first. */
      eventFeed: () => FeedLine[];
      /** Tiles the airstrike aiming preview outlined in the last rendered frame. */
      airstrikeAim: () => { tileX: number; tileY: number }[];
      /** Entities drawn with battle damage in the last frame. */
      damaged: () => DrawnDamage[];
      /** Smoke sources drawn in the last rendered frame, in world units. */
      smoke: () => DrawnSmoke[];
      /** Units drawn with an Attack Dog's pin marker in the last frame (#423). */
      pins: () => DrawnPin[];
      /** Units drawn with a chassis-front marker in the last frame (#633). */
      hulls: () => DrawnHull[];
      /** Smoke Screens drawn in the last frame (#630). */
      smokeScreens: () => DrawnSmokeScreen[];
      /** Entities drawn glowing under an Iron Curtain in the last frame (#810). */
      ironCurtains: () => DrawnIronCurtain[];
      /** Own entities the Iron Curtain's aim drew pink last frame (#810). */
      ironCurtainPreview: () => number[];
      /** The tile the Iron Curtain's aiming preview circled last frame. */
      ironCurtainAim: () => { tileX: number; tileY: number } | undefined;
      /** The Observation Tower reveal ring the last preview frame drew (#351). */
      sightPreview: () =>
        { tileX: number; tileY: number; radius: number } | undefined;
      /** The field the Crystal Extractor preview ringed last frame (#350). */
      extractorClaim: () => number | undefined;
    };
  }
}

export function installObservations(battle: BattleScene): void {
  // worldView alone can still describe the previous frame after native input
  // changes scroll/zoom. Observe completion; never force a camera preRender.
  const transform = () => {
    const c = battle.cameras.main;
    return [
      c.scrollX,
      c.scrollY,
      c.zoomX,
      c.zoomY,
      c.x,
      c.y,
      c.width,
      c.height,
      c.originX,
      c.originY,
      c.worldView.x,
      c.worldView.y,
      c.worldView.width,
      c.worldView.height,
    ];
  };
  let drawn: number[] | null = null;
  const recordDraw = () => {
    drawn = transform();
  };
  // Installation happens before Phaser boots the scene. Publish the read-only
  // hook immediately, but attach render listeners only after scene creation.
  void battle.ready.then(() => {
    battle.sys.game.events.on("postrender", recordDraw);
    battle.sys.events.once("shutdown", () =>
      battle.sys.game.events.off("postrender", recordDraw),
    );
  });
  window.__BAC__ = {
    viewDrawn: () => {
      if (drawn === null) return false;
      const c = battle.cameras.main;
      const parent = battle.scale.parent;
      if (
        parent instanceof HTMLElement &&
        parent.clientWidth > 0 &&
        parent.clientHeight > 0 &&
        (Math.abs(c.width - parent.clientWidth) > 1 ||
          Math.abs(c.height - parent.clientHeight) > 1)
      )
        return false;
      return transform().every((value, i) => value === drawn![i]);
    },
    snapshot: () =>
      structuredClone({ state: view.state, selected: view.selected }),
    advance: (ticks: number) => battle.stepTicks(ticks),
    crashNextFrame: () => battle.crashNextFrame(),
    checkVersion: async () => versionWatch()?.check(),
    eventFeed: () =>
      eventFeed
        .visible(view.state.tick)
        .map((l) => ({ ...l, at: { ...l.at } })),
    airstrikeAim: () => drawnAirstrikeAim().map((tile) => ({ ...tile })),
    damaged: () => drawnDamage().map((drawn) => ({ ...drawn })),
    smoke: () => drawnSmoke().map((source) => ({ ...source })),
    pins: () => drawnPins().map((pin) => ({ ...pin })),
    hulls: () => drawnHulls().map((hull) => ({ ...hull })),
    smokeScreens: () => drawnSmokeScreens().map((cloud) => ({ ...cloud })),
    ironCurtains: () => drawnIronCurtains().map((glow) => ({ ...glow })),
    ironCurtainPreview: () => [...drawnIronCurtainPreview()],
    ironCurtainAim: () => {
      const aim = drawnIronCurtainAim();
      return aim && { ...aim };
    },
    sightPreview: () => {
      const ring = drawnSightPreview();
      return ring && { ...ring };
    },
    extractorClaim: () => drawnExtractorClaim(),
    screenPoint: (id: number) => {
      const e = view.state.entities.find((e) => e.id === id);
      if (!e || !battle?.cameras?.main) return null;
      const camera = battle.cameras.main,
        rect = $("game").getBoundingClientRect();
      return {
        x: rect.left + (e.x * 0.04 - camera.worldView.x) * camera.zoom,
        y: rect.top + (e.y * 0.04 - camera.worldView.y) * camera.zoom,
      };
    },
    screenTile: (tileX: number, tileY: number) => {
      const camera = battle.cameras.main;
      const rect = $("game").getBoundingClientRect();
      return {
        x:
          rect.left +
          ((tileX + 0.5) * TILE_PIXELS - camera.worldView.x) * camera.zoom,
        y:
          rect.top +
          ((tileY + 0.5) * TILE_PIXELS - camera.worldView.y) * camera.zoom,
      };
    },
    damagePontoonForTest: (id: number, amount: number) => {
      const pontoon = view.state.pontoons?.find((p) => p.id === id);
      if (pontoon) damagePontoon(view.state, pontoon, amount);
    },
    pontoonAim: () => pontoonPreviewAtHover(),
  };
}
