import type Phaser from "phaser";
import type {
  Entity,
  EntityKind,
  GameState,
  PlayerId,
  UpgradeKind,
} from "@bac/shared";
import { unitUpgradeComplete, unitUpgradeRemaining } from "@bac/simulation";
import { UNIT_UPGRADES, unitUpgradeFor } from "@bac/content";

export interface VisualUpgrade {
  readonly upgrade: UpgradeKind;
  readonly label: string;
}

/**
 * Data-driven mapping from unit kind to the completed research that changes
 * its 3D battlefield look, shot tracer, and portrait. Add new entries here as
 * additional unit weapon upgrades land.
 */
const VISUAL_UPGRADE_RULES: Partial<Record<EntityKind, VisualUpgrade>> = {
  soldier: { upgrade: "sentinel-weapons", label: "Upgraded (+3)" },
  "shielded-sentinel": {
    upgrade: "sentinel-weapons",
    label: "Upgraded (+3)",
  },
};

/**
 * Returns the active visual upgrade for `(kind, owner)` at `atTick` (defaults
 * to `state.tick`), or `null` if the research has not been purchased, is still
 * in progress, or is hidden from the observer (e.g. enemy research in active
 * play / active replay via `observe()`).
 *
 * Uses the exact same completion rule as `researchComplete`: `atTick >= completedAt`.
 */
export function visualUpgradeFor(
  state: Readonly<GameState>,
  kind: EntityKind,
  owner: PlayerId,
  atTick = state.tick,
): VisualUpgrade | null {
  const rule = VISUAL_UPGRADE_RULES[kind];
  if (!rule) return null;
  const completedAt = state.players[owner].upgrades[rule.upgrade];
  if (completedAt === undefined || atTick < completedAt) return null;
  return rule;
}

/** A faint warm multiply tint: more would turn blue team paint teal. */
export const UPGRADED_TINT = 0xfff7e0;
const GOLD = 0xf2c230;
const BAR_WIDTH = 36;

export interface UpgradeLook {
  /** No upgrade bought, still installing, or in effect. */
  phase: "none" | "installing" | "upgraded";
  /** 0..1 of the installing time that has passed; 1 once upgraded. */
  progress: number;
}

/**
 * How a unit's damage upgrade should look. It reads only the unit's own
 * serialized state and the tick, so it is the same for both sides' views, and
 * it never affects the simulation.
 */
export function upgradeLook(
  state: Readonly<GameState>,
  entity: Entity,
): UpgradeLook {
  const upgrade = unitUpgradeFor(entity.kind);
  if (upgrade === undefined || entity.upgradeReadyTick === undefined)
    return { phase: "none", progress: 0 };
  if (unitUpgradeComplete(state, entity))
    return { phase: "upgraded", progress: 1 };
  const total = UNIT_UPGRADES[upgrade].upgradeTicks;
  return {
    phase: "installing",
    progress: Math.min(
      1,
      Math.max(0, 1 - unitUpgradeRemaining(state, entity) / total),
    ),
  };
}

/**
 * The upgrade's marks: a progress bar over a unit that is installing it, and
 * a gold ring plus a double-chevron badge once it is in effect. Both are on
 * the overlay, since a unit's art covers anything on the ground beneath it.
 * The sprite itself is tinted by the caller (`UPGRADED_TINT`).
 */
export function drawUpgradeLook(
  g: Phaser.GameObjects.Graphics,
  look: UpgradeLook,
  tick: number,
  x: number,
  y: number,
  headY: number,
  ringRadius: number,
  reducedMotion: boolean,
): void {
  if (look.phase === "none") return;
  if (look.phase === "installing") {
    const barY = headY - 8;
    g.fillStyle(0x141b19, 0.85);
    g.fillRect(x - BAR_WIDTH / 2 - 1, barY - 1, BAR_WIDTH + 2, 6);
    // A gentle flash shows it is working; reduced motion keeps it steady.
    const flash = reducedMotion ? 0.95 : 0.7 + 0.25 * Math.sin(tick / 2);
    g.fillStyle(GOLD, flash);
    g.fillRect(
      x - BAR_WIDTH / 2,
      barY,
      Math.round(BAR_WIDTH * look.progress),
      4,
    );
    return;
  }
  g.lineStyle(2, GOLD, 0.85);
  g.strokeEllipse(x, y, ringRadius * 2 + 6, ringRadius * 0.85 + 3);
  const bx = x - 11,
    by = headY + 4;
  g.fillStyle(0x0a1715, 0.85);
  g.fillCircle(bx, by, 6);
  g.fillStyle(GOLD, 1);
  g.fillCircle(bx, by, 5);
  g.lineStyle(1.5, 0x3a2f08, 1);
  for (const offset of [-2.2, 1.6]) {
    g.lineBetween(bx - 3, by + offset + 1.8, bx, by + offset - 1.2);
    g.lineBetween(bx, by + offset - 1.2, bx + 3, by + offset + 1.8);
  }
}
