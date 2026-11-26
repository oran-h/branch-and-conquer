import type Phaser from "phaser";
import type { GameState, PlayerId } from "@bac/shared";
import { AIR_DEPTH, isReconContact, spriteDepth } from "./recon-contacts";
import { DEFINITIONS, OBSTACLE_CLEAR_TICKS, domainOf } from "@bac/content";
import { altitudeOf, PRESENTATION } from "../art/presentation";
import { droneFlightPose, drawDroneShadow } from "./drone-flight";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";
import { entitySheet, sheetFrame } from "../art/units3d";
import { spriteTexture } from "./sprite-texture";
import {
  entityElevation,
  isBuilding,
  isCamouflaged,
  isEntrenched,
  maxEffectiveRange,
  constructionTotal,
  protectedTunnel,
} from "@bac/simulation";
import { drawBarrel, drawConstruction, drawRepair } from "./buildings";
import { RobotDogGait } from "./robot-dog-gait";
import { drawLoiterCircle, drawMunitionPips } from "./uav-overlay";
import { DamageEffects } from "./damage";
import { activeRifleHits, drawRifleHit, recoil } from "./rifle-hit";
import { activeHitFlashes, hitFlashTint } from "./hit-flash";
import { sentinelFrame, type PreviousPosition } from "./sentinel-stride";
import { HarvesterCargo } from "./harvester-cargo";
import { drawHealAura, drawHealerBadge } from "./heal-aura";
import { drawBattlefieldTeamMarker } from "./team-markers";
import { settings } from "../settings";
import { orient } from "./orientation";
import { drawIronDomeEffects } from "./iron-dome";
import { drawRotorWash, FallingWrecks, HelicopterRotors } from "./helicopter";
import { drawPortPier } from "./port";
import {
  drawUpgradeLook,
  upgradeLook,
  UPGRADED_TINT,
  visualUpgradeFor,
} from "./upgrade-look";

const SHIELD_BREAK_TICKS = 10;
/** `Phaser.TintModes` values; this module imports Phaser for types only. */
const TINT_MULTIPLY = 0;
const TINT_ADD = 2;

function drawShieldOctagon(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  radius: number,
  color: number,
  alpha: number,
  segmented: boolean,
): void {
  g.lineStyle(segmented ? 1.5 : 1.8, color, alpha);
  const rx = radius * 0.95,
    ry = radius * 0.55;
  for (let i = 0; i < 8; i++) {
    if (segmented && i % 2 === 1) continue;
    const a0 = (i * Math.PI) / 4 + Math.PI / 8,
      a1 = ((i + 1) * Math.PI) / 4 + Math.PI / 8;
    g.lineBetween(
      x + Math.cos(a0) * rx,
      y + Math.sin(a0) * ry,
      x + Math.cos(a1) * rx,
      y + Math.sin(a1) * ry,
    );
  }
}

export class EntityRenderer {
  private sprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly dogGaits = new Map<number, RobotDogGait>();
  private spriteOwners = new Map<number, PlayerId>();
  private previousShields = new Map<number, number>();
  private shieldBreakTick = new Map<number, number>();
  private readonly damage: DamageEffects;
  private readonly motion = globalThis.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  );
  private readonly cargo: HarvesterCargo;
  private readonly rotors: HelicopterRotors;
  private readonly wrecks: FallingWrecks;
  constructor(private readonly scene: Phaser.Scene) {
    this.damage = new DamageEffects(scene);
    this.cargo = new HarvesterCargo(scene);
    this.rotors = new HelicopterRotors(scene);
    this.wrecks = new FallingWrecks(scene);
  }

  spriteFor(id: number): Phaser.GameObjects.Image | undefined {
    return this.sprites.get(id);
  }
  render(
    state: GameState,
    selectedIds: readonly number[],
    previousPositions: ReadonlyMap<number, PreviousPosition>,
    interpolation: number,
    g: Phaser.GameObjects.Graphics,
    ground: Phaser.GameObjects.Graphics = g,
    reduced = false,
  ): void {
    // The camera's view in simulation units, to choose which fires to draw.
    const view = this.scene.cameras?.main?.worldView;
    this.damage.begin(
      state.entities,
      view && {
        x: view.x / scale,
        y: view.y / scale,
        width: view.width / scale,
        height: view.height / scale,
      },
    );
    const hits = activeRifleHits(state.events, state.tick);
    const flashes = activeHitFlashes(state.events, state.tick);
    const teamMarkerZoom = settings().teamMarkers
      ? this.scene.cameras.main.zoom
      : null;
    const current = new Set(state.entities.map((e) => e.id));
    // Fractional ticks, so rotors and falling wrecks move between ticks.
    const time = state.tick + interpolation;
    this.rotors.prune(current);
    for (const [id, sprite] of this.sprites)
      if (!current.has(id)) {
        sprite.destroy();
        this.cargo.remove(id);
        this.dogGaits.delete(id);
        this.sprites.delete(id);
        this.spriteOwners.delete(id);
        this.previousShields.delete(id);
        this.shieldBreakTick.delete(id);
      }
    for (const entity of state.entities) {
      if (entity.tunnel) {
        this.sprites.get(entity.id)?.setVisible(false);
        continue;
      }
      // Pre-rendered 3D sprites use one frame per direction instead of rotating.
      const sheet = entitySheet(entity.kind);
      const upgraded =
        visualUpgradeFor(state, entity.kind, entity.owner) !== null;
      const desiredTexture = spriteTexture(entity.kind, entity.owner, upgraded);
      let sprite = this.sprites.get(entity.id);
      if (!sprite) {
        sprite = this.scene.add.image(0, 0, desiredTexture);
        if (sheet) sprite.setOrigin(sheet.origin.x, sheet.origin.y);
        this.sprites.set(entity.id, sprite);
        this.spriteOwners.set(entity.id, entity.owner);
      } else if (
        this.spriteOwners.get(entity.id) !== entity.owner ||
        (sheet &&
          sprite.texture?.key !== desiredTexture &&
          typeof sprite.setTexture === "function" &&
          (!this.scene.textures || this.scene.textures.exists(desiredTexture)))
      ) {
        // Live seamless swap for upgrades and captured buildings, preserving facing/stride frame.
        sprite.setTexture(desiredTexture, sprite.frame?.name);
        this.spriteOwners.set(entity.id, entity.owner);
      }
      const previous = previousPositions.get(entity.id) ?? entity;
      sprite.setVisible(true);
      const x = (previous.x + (entity.x - previous.x) * interpolation) * scale,
        y = (previous.y + (entity.y - previous.y) * interpolation) * scale;
      const entrenched = isEntrenched(state, entity);
      const renderY = entrenched ? y + 7 : y;
      const size = sheet?.displaySize ?? PRESENTATION[entity.kind].displaySize;
      // A flyer's body is lifted off its ground position and drawn above
      // everything on the ground, including the overlay layer's shadows.
      const lift = altitudeOf(entity.kind);
      sprite
        .setPosition(x, renderY - lift)
        .setDisplaySize(size, size)
        .setDepth(
          spriteDepth(y, {
            lift,
            water: domainOf(entity.kind) === "water",
            contact: isReconContact(state, entity),
          }),
        );
      const hit = hits.get(entity.id);
      if (hit) {
        const shift = recoil(hit, reduced);
        if (shift) {
          const angle = hit.angle;
          sprite.setPosition(
            x + Math.cos(angle) * shift,
            renderY - lift + Math.sin(angle) * shift,
          );
        }
        drawRifleHit(g, x, renderY - lift, hit, reduced);
        hits.delete(entity.id);
      }
      if (entity.kind === "soldier") {
        sprite.setFrame(
          sentinelFrame(entity.facing, previous, entity, interpolation),
        );
      } else if (entity.kind === "anti-tank-drone") {
        const flight = droneFlightPose(
          entity.id,
          entity.facing,
          state.tick,
          interpolation,
          entity.x - previous.x,
          this.motion?.matches ?? false,
        );
        drawDroneShadow(ground, x, y);
        sprite
          .setY(y - flight.lift)
          .setDepth(state.map.height * TILE_PIXELS + y)
          .setFrame(flight.frame)
          .setRotation(flight.bank);
      } else if (sheet) sprite.setFrame(sheetFrame(entity.kind, entity.facing));
      else if (entity.kind === "robot-dog") {
        let gait = this.dogGaits.get(entity.id);
        if (!gait) {
          gait = new RobotDogGait();
          this.dogGaits.set(entity.id, gait);
        }
        const resting =
          (entity.order.type === "disarm-mine" &&
            entity.order.completesAt !== null) ||
          (this.motion?.matches ?? false);
        sprite.setFrame(gait.frame(previous, entity, interpolation, resting));
        // Mirror the side profile for westward travel, keeping the paws below the body.
        const west = Math.cos(entity.facing) < 0;
        sprite.setFlipX(west);
        sprite.setRotation(Math.sin(entity.facing) * (west ? -0.32 : 0.32));
      } else if (!isBuilding(entity))
        orient(sprite, entity.kind, entity.facing);
      if (typeof sprite.setCrop === "function") {
        if (entrenched && sprite.frame) {
          sprite.setCrop(
            0,
            0,
            sprite.frame.width,
            Math.round(sprite.frame.height * 0.58),
          );
        } else {
          sprite.setCrop();
        }
      }
      // Sites under construction are drawn faded until they become active,
      // and so are the player's own camouflaged units (#321); the enemy's
      // are not in the observation at all.
      sprite.setAlpha(
        entity.construction > 0 ? 0.55 : isCamouflaged(state, entity) ? 0.4 : 1,
      );
      if (entity.kind === "aircraft")
        this.rotors.draw(entity, sprite, time, reduced);
      if (entity.kind === "port") drawPortPier(ground, state, entity, x, y);
      drawHealAura(ground, state, entity, x, y, interpolation);
      drawHealerBadge(g, entity, x, renderY - (sheet ? sheet.height : 20));
      // A bought damage upgrade: a progress bar while it installs, then a
      // ring and badge. Its gold body tint is set after the damage marks.
      const look = upgradeLook(state, entity);
      drawUpgradeLook(
        g,
        look,
        state.tick,
        x,
        renderY,
        renderY - (sheet ? sheet.height : 20),
        PRESENTATION[entity.kind].selectionRadius,
        reduced,
      );
      drawBarrel(g, entity, x, renderY, state.tick);
      drawIronDomeEffects(g, entity, x, renderY, state.tick);
      drawConstruction(
        g,
        entity,
        x,
        y,
        entity.construction > 0 ? constructionTotal(state, entity) : undefined,
      );
      if (protectedTunnel(state, entity)) {
        g.lineStyle(2, 0x87c9ef, 0.9);
        g.strokeEllipse(x, y, 52, 38);
      }
      drawRepair(g, entity, x, y);
      if (entity.order.type === "clear" && entity.clearProgress > 0) {
        const progress = Math.min(
          1,
          entity.clearProgress / OBSTACLE_CLEAR_TICKS,
        );
        const barW = 36;
        g.fillStyle(0x141b19, 0.85);
        g.fillRect(x - barW / 2 - 1, y - 34, barW + 2, 6);
        g.fillStyle(0xf0b842, 0.95);
        g.fillRect(x - barW / 2, y - 33, Math.round(barW * progress), 4);
        // Subtle dust pulse at the front blade while pushing rock.
        const bladeX = x + Math.cos(entity.facing) * 20;
        const bladeY = y + Math.sin(entity.facing) * 20;
        const pulse = (state.tick % 8) / 8;
        g.fillStyle(0xc8ba9c, 0.45 * (1 - pulse));
        g.fillCircle(bladeX, bladeY, 4 + pulse * 6);
      }
      // The hit flash below adds its tint; damage marks multiply theirs.
      const tintable = typeof sprite.setTintMode === "function";
      if (tintable && sprite.tintMode !== TINT_MULTIPLY)
        sprite.setTintMode(TINT_MULTIPLY);
      // A flyer burns on its lifted body, not on its ground shadow.
      this.damage.draw(sprite, entity, x, y - lift, state.tick + interpolation);
      // That clears an undamaged unit's tint every frame, so the upgrade's
      // gold goes on afterwards; scorching keeps priority over it.
      if (look.phase === "upgraded" && !sprite.isTinted)
        sprite.setTint(UPGRADED_TINT);
      // A direct hit lights the target up for a moment (#493), so it is clear
      // who is being hurt.
      const flash = flashes.get(entity.id);
      if (flash && tintable)
        sprite.setTint(hitFlashTint(flash, reduced)).setTintMode(TINT_ADD);
      const selected = selectedIds.includes(entity.id);
      const radius = PRESENTATION[entity.kind].selectionRadius;
      // A baked sprite is anchored at its position; flat sprites are centered on it.
      const ringY = sheet ? renderY : renderY + radius * 0.35;
      if (lift > 0) {
        // The ground shadow shows where the flyer really is.
        g.fillStyle(0x06100e, 0.5);
        g.fillEllipse(x, ringY, radius * 2, radius * 0.85);
        if (entity.kind === "aircraft" && !reduced)
          drawRotorWash(ground, entity.id, x, ringY, radius, time);
      }
      if (teamMarkerZoom !== null)
        drawBattlefieldTeamMarker(
          g,
          entity.owner,
          x,
          ringY + radius * 0.43 + 7 / teamMarkerZoom,
          teamMarkerZoom,
        );
      if (entity.maxShield > 0) {
        const previousShield = this.previousShields.get(entity.id);
        if (
          ((previousShield !== undefined && previousShield > 0) ||
            hit?.shieldBreakTick !== undefined) &&
          entity.shield === 0
        ) {
          this.shieldBreakTick.set(
            entity.id,
            hit?.shieldBreakTick ?? state.tick,
          );
        }
        this.previousShields.set(entity.id, entity.shield);
        if (entity.shield > 0) {
          drawShieldOctagon(g, x, ringY, radius + 2, 0x5bc0eb, 0.85, false);
        } else {
          const breakTick = this.shieldBreakTick.get(entity.id);
          if (
            breakTick !== undefined &&
            state.tick - breakTick >= 0 &&
            state.tick - breakTick < SHIELD_BREAK_TICKS
          ) {
            const fade =
              (SHIELD_BREAK_TICKS - (state.tick - breakTick)) /
              SHIELD_BREAK_TICKS;
            drawShieldOctagon(
              g,
              x,
              ringY,
              radius + 5,
              0x9be2ff,
              0.9 * fade,
              true,
            );
          }
          drawShieldOctagon(g, x, ringY, radius + 2, 0x7b939c, 0.65, true);
        }
      }
      if (selected) {
        const ring = entity.kind === "anti-tank-drone" ? ground : g;
        ring.lineStyle(1.5, 0xbad787, 0.9);
        ring.strokeEllipse(x, ringY, radius * 2, radius * 0.85);
        ring.fillStyle(0xd1e6a4, 0.9);
        ring.fillCircle(x, ringY + radius * 0.43, 2);
        if (lift > 0) {
          // Join the ground ring to the raised body.
          g.lineStyle(1, 0xbad787, 0.5);
          g.lineBetween(x, ringY, x, y - lift);
        }
        // A UAV of yours shows the area it circles (#589).
        if (entity.uav && entity.owner === 0) drawLoiterCircle(ground, entity);
        const baseRange = DEFINITIONS[entity.kind].range;
        if (baseRange > 0 && entityElevation(state, entity) > 0) {
          ground.lineStyle(1, 0xd8ec9c, 0.34);
          ground.strokeCircle(
            x,
            y,
            maxEffectiveRange(state, entity, baseRange) * scale,
          );
        }
        if (
          entity.order.type === "move" ||
          entity.order.type === "attack-move"
        ) {
          let prevX = entity.order.destination.x * scale;
          let prevY = entity.order.destination.y * scale;
          const activeColor =
            entity.order.type === "attack-move" ? 0xf4976c : 0xbad787;
          g.lineStyle(1, activeColor, 0.28);
          g.lineBetween(x, y - lift, prevX, prevY);
          const waypoints = entity.waypoints ?? [];
          if (waypoints.length) {
            g.fillStyle(activeColor, 0.55);
            g.fillCircle(prevX, prevY, 2.5);
          }
          for (const wp of waypoints) {
            const wx = wp.destination.x * scale;
            const wy = wp.destination.y * scale;
            const wpColor = wp.type === "attack-move" ? 0xf4976c : 0xbad787;
            g.lineStyle(1.2, wpColor, 0.45);
            g.lineBetween(prevX, prevY, wx, wy);
            g.fillStyle(wpColor, 0.8);
            g.fillCircle(wx, wy, 2.5);
            g.lineStyle(1, 0x0b1410, 0.7);
            g.strokeCircle(wx, wy, 3.5);
            prevX = wx;
            prevY = wy;
          }
        }
      }
      if (
        entity.kind !== "headquarters" &&
        (selected ||
          entity.health < entity.maxHealth ||
          entity.shield < entity.maxShield ||
          isBuilding(entity))
      ) {
        const building = isBuilding(entity);
        const width = building ? 32 : entity.kind === "tank" ? 36 : 27;
        // The Drone positions its own body (see droneFlightPose); an Aircraft
        // is lifted by its altitude.
        const barOriginY =
          entity.kind === "anti-tank-drone" ? sprite.y : y - lift;
        const barY =
          barOriginY -
          (sheet
            ? sheet.height + 6
            : lift > 0
              ? size / 2 + 4
              : building
                ? 30
                : 20);
        g.fillStyle(0x0a1715, 0.9);
        g.fillRect(
          x - width / 2 - 1,
          barY - 1,
          width + 2,
          entity.maxShield > 0 ? 8 : 5,
        );
        g.fillStyle(entity.owner === 0 ? 0x89c9de : 0xf18c78);
        g.fillRect(
          x - width / 2,
          barY,
          width * Math.max(0, entity.health / entity.maxHealth),
          3,
        );
        // A selected UAV of yours shows its munitions under the bar (#589).
        if (entity.uav && entity.owner === 0 && selected)
          drawMunitionPips(
            g,
            entity,
            x,
            barY + (entity.maxShield > 0 ? 8 : 5) + 1,
          );
        if (entity.maxShield > 0) {
          g.fillStyle(0x1d3540, 0.95);
          g.fillRect(x - width / 2, barY + 4, width, 2);
          if (entity.shield > 0) {
            g.fillStyle(0x5bc0eb);
            g.fillRect(
              x - width / 2,
              barY + 4,
              width * Math.max(0, entity.shield / entity.maxShield),
              2,
            );
          }
        }
      }
      if (DEFINITIONS[entity.kind].behavior === "harvest")
        this.cargo.update(entity, x, y, g);
    }
    // A lethal shot still marks the recorded point after the target is removed.
    for (const hit of hits.values()) {
      drawRifleHit(
        g,
        hit.event.to.x * scale,
        hit.event.to.y * scale,
        hit,
        reduced,
      );
    }
    this.cargo.drawPickups(state, interpolation, g);
    this.wrecks.render(state, time, ground, AIR_DEPTH, reduced);
  }
  reset(): void {
    for (const [id, sprite] of this.sprites) {
      sprite.destroy();
      this.cargo.remove(id);
    }
    this.sprites.clear();
    this.dogGaits.clear();
    this.spriteOwners.clear();
    this.rotors.reset();
    this.wrecks.reset();
    this.previousShields.clear();
    this.shieldBreakTick.clear();
    this.damage.reset();
  }
}
