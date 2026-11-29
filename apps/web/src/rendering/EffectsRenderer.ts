import { DEFINITIONS, FLAME_HALF_ANGLE } from "@bac/content";
import type Phaser from "phaser";
import { HIDDEN_SOURCE } from "@bac/simulation";
import type { EntityKind, GameState } from "@bac/shared";
import { altitudeOf, PRESENTATION } from "../art/presentation";
import { view } from "../game/session";
import { playObservedEventSound } from "../soundscape/event-sound";
import { WORLD_TO_SCREEN as scale } from "./metrics";
import { muzzle } from "./buildings";
import { sheetMuzzle } from "../art/units3d";
import { drawArtilleryShot } from "./artillery-shot";
import { shooterLiftOf, targetLiftOf } from "./shot-height";
import { drawDroneImpact } from "./drone-impact";
import { strikePlaneY } from "./airstrikes";
import {
  drawBlast,
  drawRocketShot as drawSalvoShot,
  ROCKET_BLAST_TICKS,
  ROCKET_FLIGHT_TICKS,
  SPLASH_BLAST_TICKS,
  WRECK_BLAST_TICKS,
} from "./rockets";
import { drawRocketShot, ROCKET_LAUNCH_HEIGHT } from "./rocket-shot";
import { drawGrenadeShot } from "./grenade-shot";
import { drawCrush } from "./crush-effect";
import { visualUpgradeFor } from "./upgrade-look";
import {
  drawDestructionFireball,
  drawImpactSparks,
  drawMuzzleCone,
  isHiddenOrigin,
  isHiddenTarget,
} from "./combat-vfx";
import { TEAM_SHOT } from "./team-shot";
import { SPLASH } from "@bac/content";

const SHOT_LIFETIME = 8;
/** Ticks a rifle tracer stays on screen (#493): long enough to follow. */
const RIFLE_TRACER_TICKS = 6;
const IMPACT_LIFETIME = 12;
const DESTRUCTION_LIFETIME = 24;
/** Ticks the interceptor's trail lingers and the downed plane's fireball lasts. */
const INTERCEPT_TRAIL = 8;
const INTERCEPT_EXPLOSION = 26;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

export class EffectsRenderer {
  private nextSoundTick = 0;
  /**
   * Every shooter's kind seen this match. A shot stays on screen for several
   * ticks, so its effect must not depend on the shooter still being alive.
   * Entity ids are never reused within a match.
   */
  private readonly kinds = new Map<number, EntityKind>();

  /**
   * `interpolation` is how far the view is between the previous tick and this
   * one (0..1), as for unit positions, so a moving effect does not jump.
   */
  render(
    state: GameState,
    g: Phaser.GameObjects.Graphics,
    interpolation = 1,
  ): void {
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    // Heavy shots are chosen per kind through `tracer: "heavy"` (the Sniper
    // Tower and the Tank), so a balance change to damage does not change how a
    // unit's shots look or sound.
    for (const e of state.entities) this.kinds.set(e.id, e.kind);
    const crushed = new Set(
      state.events.filter((e) => e.type === "crushed").map((e) => e.entityId),
    );
    const flyers = state.entities.some((e) => altitudeOf(e.kind) > 0);
    for (const event of state.events) {
      if (event.tunnelId !== undefined) continue;
      const age = state.tick - event.tick;
      const targetLift = targetLiftOf(
        event,
        this.kinds,
        state.entities,
        flyers,
      );
      const x = event.to.x * scale,
        y = event.to.y * scale - targetLift;
      if (event.type === "crushed") {
        drawCrush(g, x, y, age, reduced);
        continue;
      }
      const shooter =
        event.type === "shot" ? this.kinds.get(event.entityId) : undefined;
      const shooterLift = shooterLiftOf(event, this.kinds);
      const rifle = event.hit && !PRESENTATION[event.hit.shooterKind].tracer;
      const artillery =
        shooter !== undefined && PRESENTATION[shooter]?.tracer === "artillery";
      const heavy =
        shooter !== undefined && PRESENTATION[shooter]?.tracer === "heavy";
      if (event.type === "splash-hit") {
        // A victim's blast goes off when the rockets arrive, not on the
        // damage tick, so it matches the drawn impact.
        drawBlast(
          g,
          x,
          y,
          age - ROCKET_FLIGHT_TICKS,
          SPLASH_BLAST_TICKS,
          0.6,
          event.to.x + event.to.y,
          reduced,
        );
      }
      if (event.type === "wreck-impact") {
        drawBlast(
          g,
          x,
          y,
          age,
          WRECK_BLAST_TICKS,
          2.1,
          event.to.x + event.to.y,
          reduced,
        );
      }
      if (event.type === "strike-drone-impact" && age < 20) {
        // A drone blast: a hot core and a ring spreading over the 3 x 3 area.
        const fade = (20 - age) / 20;
        g.fillStyle(0xffd28a, 0.8 * fade);
        g.fillCircle(x, y, reduced ? 22 : 12 + age * 1.6);
        g.lineStyle(3, 0xff8f4a, fade);
        g.strokeCircle(x, y, reduced ? 50 : 20 + age * 3);
      }
      if (event.type === "intercept" && age < SHOT_LIFETIME) {
        // Rifle fire up at a drone: a short bright line to its flight height.
        const fade = (SHOT_LIFETIME - age) / SHOT_LIFETIME;
        g.lineStyle(1.6, 0xfff0bd, fade);
        g.lineBetween(
          event.from.x * scale,
          event.from.y * scale - 8,
          x,
          y - 26,
        );
        g.fillStyle(0xffe5aa, fade);
        g.fillCircle(x, y - 26, 2.5);
      }
      if (
        (event.type === "drone-down" || event.type === "recon-down") &&
        age < 14
      ) {
        // Shot down: a small dark puff where it fell.
        g.fillStyle(0x4b4f4c, (14 - age) / 18);
        g.fillCircle(x, y - 26, reduced ? 9 : 5 + age * 0.6);
      }
      // Rockets are for the ground; at a flyer the helicopter's chin gun
      // fires, drawn as an ordinary light tracer.
      const rocket =
        shooter !== undefined &&
        PRESENTATION[shooter]?.tracer === "rocket" &&
        targetLift === 0;

      const salvo =
        shooter !== undefined && PRESENTATION[shooter]?.tracer === "salvo";
      const grenade =
        shooter !== undefined && PRESENTATION[shooter]?.tracer === "grenade";
      if (event.type === "drone-impact" || event.type === "drone-splash-hit") {
        drawDroneImpact(g, event.type, x, y, age, reduced);
      }
      if (event.type === "airstrike-impact" && age < 12) {
        g.fillStyle(0xffcf72, (12 - age) / 16);
        g.fillCircle(x, y, reduced ? 13 : 8 + age);
      }
      if (event.type === "airstrike-intercepted" && age < INTERCEPT_EXPLOSION) {
        // The dome hits the bomber at once: a bright trail from its tubes
        // fades while the plane breaks up in a fireball and its wings fall.
        // The fog of war can redact either end (see `observe`). A hidden dome
        // loses its id and leaves both ends on the plane, which still explodes
        // with no trail. A hidden plane leaves both ends on the dome, so only
        // the launch shows and nothing explodes over the dome.
        const dome = this.kinds.get(event.entityId);
        const mouth =
          dome === undefined
            ? null
            : muzzle(dome, event.from.x * scale, event.from.y * scale, 0);
        const fromX = mouth?.x ?? event.from.x * scale,
          fromY = mouth?.y ?? event.from.y * scale,
          planeHidden =
            event.entityId !== HIDDEN_SOURCE &&
            event.from.x === event.to.x &&
            event.from.y === event.to.y,
          planeY = strikePlaneY(y),
          progress = age / INTERCEPT_EXPLOSION;
        if (age < INTERCEPT_TRAIL) {
          const fade = (INTERCEPT_TRAIL - age) / INTERCEPT_TRAIL;
          if (planeHidden) {
            g.fillStyle(0xffe5aa, 0.9 * fade);
            g.fillCircle(fromX, fromY, reduced ? 6 : 4 + 5 * fade);
          } else if (event.entityId !== HIDDEN_SOURCE) {
            g.lineStyle(4, 0x18251b, 0.35 * fade);
            g.lineBetween(fromX, fromY, x, planeY);
            g.lineStyle(2, event.owner === 0 ? 0xbfe9ff : 0xffd0bd, fade);
            g.lineBetween(fromX, fromY, x, planeY);
          }
        }
        if (!planeHidden) {
          g.fillStyle(0xff9a3c, (1 - progress) * 0.85);
          g.fillCircle(x, planeY, reduced ? 24 : 10 + progress * 30);
          g.fillStyle(0xfff0b0, (1 - progress) * 0.95);
          g.fillCircle(x, planeY, reduced ? 12 : 5 + progress * 14);
          if (!reduced) {
            g.lineStyle(2, 0xffffff, 1 - progress);
            g.strokeCircle(x, planeY, 14 + progress * 40);
            // Wreckage thrown out and falling.
            for (let piece = 0; piece < 7; piece++) {
              const angle = piece * 0.9 + event.entityId,
                spread = 8 + progress * 34 * (0.6 + 0.1 * (piece % 4)),
                fall = progress * progress * 42,
                px = x + Math.cos(angle) * spread,
                py = planeY + Math.sin(angle) * spread * 0.6 + fall;
              g.fillStyle(piece % 2 ? 0x243538 : 0x69accc, 1 - progress);
              g.fillTriangle(px - 3, py, px + 3, py - 2, px, py + 4);
            }
          }
        }
      }
      if (event.type === "shot") {
        const aim = Math.atan2(
          event.to.y - event.from.y,
          event.to.x - event.from.x,
        );
        const tip = shooter !== undefined ? sheetMuzzle(shooter, aim) : null;
        const start = (tip
          ? {
              x: event.from.x * scale + tip.x,
              y: event.from.y * scale - shooterLift + tip.y,
            }
          : null) ??
          (shooter !== undefined
            ? muzzle(
                shooter,
                event.from.x * scale,
                event.from.y * scale - shooterLift,
                aim,
              )
            : null) ?? {
            x: event.from.x * scale,
            y: event.from.y * scale - shooterLift,
          };
        const fromX = start.x,
          fromY = start.y,
          hiddenOrigin = isHiddenOrigin(event),
          hiddenTarget = isHiddenTarget(event),
          shotAngle = Math.atan2(y - fromY, x - fromX);
        if (hiddenOrigin) {
          // Shot from unexplored shroud: show impact sparks at `to` only (never reveal shooter).
          if (age < SHOT_LIFETIME) {
            const fade = (SHOT_LIFETIME - age) / SHOT_LIFETIME;
            drawImpactSparks(
              g,
              x,
              y,
              event.tick + event.to.x,
              7,
              fade,
              4,
              reduced,
            );
          }
        } else if (
          !hiddenTarget &&
          (shooter ?? event.hit?.shooterKind) === "flame-trooper"
        ) {
          if (age < SHOT_LIFETIME) {
            const fade = 1 - age / SHOT_LIFETIME;
            const reach = DEFINITIONS["flame-trooper"].weapon!.range * scale;
            const originX = event.from.x * scale;
            const originY = event.from.y * scale - shooterLift;
            for (let tongue = -2; tongue <= 2; tongue++) {
              const heading = aim + (tongue * FLAME_HALF_ANGLE) / 2.5;
              const length =
                reach * (0.82 + 0.18 * Math.cos(tongue * 2 + age * 0.8));
              g.fillStyle(0xef5424, 0.62 * fade);
              g.fillEllipse(
                originX + Math.cos(heading) * length * 0.64,
                originY + Math.sin(heading) * length * 0.64,
                length * 0.55,
                length * 0.55,
              );
            }
            g.fillStyle(0xffb43b, 0.85 * fade);
            g.fillTriangle(
              originX,
              originY,
              originX + Math.cos(aim - 0.22) * reach * 0.76,
              originY + Math.sin(aim - 0.22) * reach * 0.76,
              originX + Math.cos(aim + 0.22) * reach * 0.76,
              originY + Math.sin(aim + 0.22) * reach * 0.76,
            );
          }
        } else if (hiddenTarget) {
          // Target in unexplored shroud: show brief muzzle flash at `from` only (no false impact).
          if (age < 4) {
            const fade = (4 - age) / 4;
            drawMuzzleCone(
              g,
              fromX,
              fromY,
              0,
              heavy ? 12 : 8,
              heavy ? 4.5 : 3,
              fade,
              reduced,
            );
          }
        } else if (artillery) {
          drawArtilleryShot(
            g,
            { x: fromX, y: fromY },
            { x, y },
            age,
            reduced,
            event.owner,
          );
        } else if (rocket) {
          // The missile leaves the launcher on the soldier's shoulder. A shot
          // is first drawn one tick after it fires, so the flight starts there.
          drawRocketShot(
            g,
            { x: fromX, y: fromY - ROCKET_LAUNCH_HEIGHT },
            { x, y },
            age - 1 + interpolation,
            reduced,
            event.owner,
          );
        } else if (salvo) {
          drawSalvoShot(
            g,
            { x: fromX, y: fromY },
            { x, y },
            age,
            reduced,
            event.owner,
          );
          drawBlast(
            g,
            x,
            y,
            age - ROCKET_FLIGHT_TICKS,
            ROCKET_BLAST_TICKS,
            1,
            event.entityId + event.tick,
            reduced,
          );
        } else if (grenade) {
          drawGrenadeShot(
            g,
            { x: fromX, y: fromY },
            { x, y },
            age,
            (SPLASH[shooter]?.radius ?? 0) * scale,
            event.owner,
            reduced,
          );
        } else if (heavy && age < SHOT_LIFETIME) {
          // A slow, heavy shot: directional muzzle cone, thick team-tinted trail
          // with a bright core, and a crisp impact spark burst.
          const fade = (SHOT_LIFETIME - age) / SHOT_LIFETIME;
          if (age < 4) {
            drawMuzzleCone(
              g,
              fromX,
              fromY,
              shotAngle,
              14,
              5,
              (4 - age) / 4,
              reduced,
            );
          }
          g.lineStyle(4, TEAM_SHOT[event.owner], 0.6 * fade);
          g.lineBetween(fromX, fromY, x, y);
          g.lineStyle(1.8, 0xfffbe8, fade);
          g.lineBetween(fromX, fromY, x, y);
          drawImpactSparks(
            g,
            x,
            y,
            event.entityId + event.tick,
            reduced ? 5 : 4 + (SHOT_LIFETIME - age) * 0.65,
            fade,
            5,
            reduced,
          );
        } else if (!heavy && age < SHOT_LIFETIME) {
          const progress = clamp(age / SHOT_LIFETIME, 0, 1),
            alpha = 1 - progress,
            beamColor = TEAM_SHOT[event.owner];
          if (rifle) {
            // Hitscan rifles reach the target on the damage tick. The fading
            // trail is a follow-through (#493): a dark edge so it shows on any
            // ground, the side's colour, and a bright core, paired with a
            // directional muzzle cone and crisp impact sparks. Check upgrade
            // status at `event.tick` so shots fired before completion do not
            // change retroactively.
            const shooterKind = shooter ?? event.hit?.shooterKind;
            const upgradedShot =
              shooterKind !== undefined &&
              visualUpgradeFor(state, shooterKind, event.owner, event.tick) !==
                null;
            // The Machine Gunner (#253) draws only its own stream of rounds.
            if (shooter !== undefined && PRESENTATION[shooter]?.rapidFire) {
              if (age >= 1 && age <= 3) {
                // A shot is first drawn on the tick after it fires (age 1). One
                // short dash per shot, a third of the way further each tick, so
                // a shot every three ticks keeps a stream of rounds in the air.
                const head = age / 3,
                  tail = Math.max(0, head - 0.3),
                  endY = y - 10;
                g.lineStyle(2, beamColor, 1);
                g.lineBetween(
                  lerp(fromX, x, tail),
                  lerp(fromY, endY, tail),
                  lerp(fromX, x, head),
                  lerp(fromY, endY, head),
                );
                if (age === 1 && !reduced) {
                  g.fillStyle(0xffe5aa, 0.9);
                  g.fillCircle(fromX, fromY, 5);
                }
              }
            } else if (age < RIFLE_TRACER_TICKS) {
              const fade = 1 - age / RIFLE_TRACER_TICKS;
              g.lineStyle(4.5, 0x18251b, 0.4 * fade);
              g.lineBetween(fromX, fromY, x, y - 10);
              const outerColor = upgradedShot
                ? event.owner === 0
                  ? 0x7ce8ff
                  : 0xffaa6b
                : beamColor;
              g.lineStyle(upgradedShot ? 3.0 : 2.5, outerColor, fade);
              g.lineBetween(fromX, fromY, x, y - 10);
              g.lineStyle(
                upgradedShot ? 1.5 : 1,
                upgradedShot ? 0xfff0a3 : 0xfffbe8,
                fade,
              );
              g.lineBetween(fromX, fromY, x, y - 10);
              if (age < 3) {
                const flash = 1 - age / 3;
                drawMuzzleCone(
                  g,
                  fromX,
                  fromY,
                  Math.atan2(y - 10 - fromY, x - fromX),
                  9,
                  3.2,
                  flash,
                  reduced,
                );
                drawImpactSparks(
                  g,
                  x,
                  y - 10,
                  event.entityId + event.tick,
                  4.5,
                  flash * 0.85,
                  3,
                  reduced,
                );
              }
            }
          } else if (reduced) {
            g.lineStyle(2, beamColor, alpha);
            g.lineBetween(fromX, fromY, x, y);
            g.fillStyle(0xfff3c4, alpha);
            g.fillCircle(x, y, 3);
          } else {
            const tailProgress = clamp(progress - 0.35, 0, 1),
              headX = lerp(fromX, x, progress),
              headY = lerp(fromY, y, progress),
              tailX = lerp(fromX, x, tailProgress),
              tailY = lerp(fromY, y, tailProgress);
            g.lineStyle(3.6, 0x18251b, alpha * 0.45);
            g.lineBetween(tailX, tailY, headX, headY);
            g.lineStyle(2.4, beamColor, alpha);
            g.lineBetween(tailX, tailY, headX, headY);
            g.fillStyle(0xfff3c4, alpha);
            g.fillCircle(headX, headY, 3.5);
            if (age < 3) {
              drawMuzzleCone(
                g,
                fromX,
                fromY,
                shotAngle,
                11,
                4,
                (3 - age) / 3,
                reduced,
              );
            }
          }
        }
        if (
          !hiddenOrigin &&
          !hiddenTarget &&
          !artillery &&
          !rocket &&
          !grenade &&
          !rifle &&
          !reduced &&
          age >= SHOT_LIFETIME &&
          age < SHOT_LIFETIME + IMPACT_LIFETIME
        ) {
          const impactAge = age - SHOT_LIFETIME,
            impactAlpha = (IMPACT_LIFETIME - impactAge) / IMPACT_LIFETIME,
            impactRadius = (heavy ? 6 : 4) + impactAge * (heavy ? 2.2 : 1.8);
          g.lineStyle(heavy ? 2.2 : 1.5, 0xffd77d, impactAlpha * 0.8);
          g.strokeCircle(x, y, impactRadius);
          for (let particle = 0; particle < 4; particle++) {
            const angle =
                (event.entityId * 1.7 + particle * Math.PI * 0.5) %
                (Math.PI * 2),
              length = impactRadius * 0.75;
            g.lineBetween(
              x + Math.cos(angle) * impactRadius * 0.4,
              y + Math.sin(angle) * impactRadius * 0.4,
              x + Math.cos(angle) * length,
              y + Math.sin(angle) * length,
            );
          }
        }
      }
      if (event.type === "heal" && age < 10) {
        const fade = (10 - age) / 10;
        g.lineStyle(1.5, 0x8dffb0, fade * 0.8);
        g.strokeCircle(x, y, reduced ? 9 : 5 + age * 0.8);
        g.fillStyle(0x8dffb0, fade);
        g.fillRect(x - 3, y - 1 - (reduced ? 0 : age), 6, 2);
        g.fillRect(x - 1, y - 3 - (reduced ? 0 : age), 2, 6);
      }
      if (event.type === "obstacle-cleared" && age < 18) {
        const progress = age / 18;
        const alpha = 1 - progress;
        const radius = reduced ? 16 : 10 + progress * 24;
        g.fillStyle(0xb7a789, alpha * 0.45);
        g.fillCircle(x, y, radius);
        g.lineStyle(2, 0xd4c29a, alpha * 0.75);
        g.strokeCircle(x, y, radius * 0.85);
        if (!reduced) {
          for (let i = 0; i < 6; i++) {
            const angle =
              (event.entityId * 1.3 + i * (Math.PI / 3)) % (Math.PI * 2);
            const dist = 6 + progress * 26;
            g.fillStyle(i % 2 === 0 ? 0x8e8677 : 0xc5b79c, alpha * 0.9);
            g.fillRect(
              x + Math.cos(angle) * dist - 2,
              y + Math.sin(angle) * dist - 2,
              4,
              4,
            );
          }
        }
      }
      if (event.type === "bridge-destroyed" && age < 36) {
        // A collapsing span (#594): spreading splash rings and falling slabs.
        const progress = age / 36,
          alpha = 1 - progress;
        const seed = event.bridgeId ?? 1;
        for (let ring = 0; ring < 3; ring++) {
          const radius = reduced ? 28 + ring * 10 : 14 + ring * 12 + age * 1.4;
          g.lineStyle(2, 0xbfe3e8, alpha * (0.75 - ring * 0.2));
          g.strokeCircle(x, y, radius);
        }
        g.fillStyle(0x9a958a, alpha * 0.35);
        g.fillCircle(x, y, reduced ? 30 : 18 + progress * 30);
        if (!reduced) {
          for (let i = 0; i < 10; i++) {
            const angle = (seed * 1.9 + i * (Math.PI / 5)) % (Math.PI * 2);
            const dist = 10 + progress * 46;
            g.fillStyle(i % 2 === 0 ? 0x6a6d63 : 0x8e8677, alpha);
            g.fillRect(
              x + Math.cos(angle) * dist - 3,
              y + Math.sin(angle) * dist - 3 + progress * 10,
              6,
              5,
            );
          }
        }
      }
      if (
        event.type === "destroyed" &&
        !crushed.has(event.entityId) &&
        age < DESTRUCTION_LIFETIME
      ) {
        drawDestructionFireball(
          g,
          x,
          y,
          event.entityId,
          age / DESTRUCTION_LIFETIME,
          reduced,
        );
      }
      if (
        event.tick >= this.nextSoundTick &&
        view.started &&
        !view.paused &&
        state.outcome === "playing" &&
        !document.hidden &&
        event.tunnelId === undefined
      )
        playObservedEventSound(event, this.kinds);
    }
    // step() has finished every tick before state.tick when rendering begins.
    this.nextSoundTick = state.tick;
  }
  reset(): void {
    this.nextSoundTick = 0;
    this.kinds.clear();
  }
}
