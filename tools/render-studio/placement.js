/**
 * Footprint-based spatial placement registry preventing geometric clipping
 * between trees, rocks, cliffs, roads, buildings, and units.
 */
export class SpatialRegistry {
  constructor() {
    this.items = [];
  }

  /** Registers an occupied circular footprint in world XZ space. */
  add(x, z, radius, kind) {
    this.items.push({ x, z, radius, kind });
  }

  /**
   * Checks whether a candidate circle (x, z, radius) respects minimum clearances
   * against existing footprints. `overlapRules` maps existing kind -> allowed
   * overlap factor (1.0 = touch edge, >1.0 = extra gap, <1.0 = gentle canopy overlap).
   */
  canPlace(x, z, radius, overlapRules = {}) {
    for (const item of this.items) {
      const factor = overlapRules[item.kind] ?? 1.0;
      const minDist = (radius + item.radius) * factor;
      if (Math.hypot(x - item.x, z - item.z) < minDist) return false;
    }
    return true;
  }

  /** Returns minimum edge-to-edge distance to any registered item of `kind`. */
  clearanceTo(x, z, kind) {
    let best = Infinity;
    for (const item of this.items) {
      if (item.kind !== kind) continue;
      const d = Math.hypot(x - item.x, z - item.z) - item.radius;
      if (d < best) best = d;
    }
    return best;
  }
}
