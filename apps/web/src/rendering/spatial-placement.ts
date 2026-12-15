/**
 * Footprint-based spatial placement registry preventing geometric clipping
 * between trees, granite rock outcrops, roads, and buildings across all maps
 * (including procedurally generated Random Maps).
 */
export class SpatialRegistry {
  private readonly items: {
    x: number;
    y: number;
    radius: number;
    kind: string;
  }[] = [];

  add(x: number, y: number, radius: number, kind: string): void {
    this.items.push({ x, y, radius, kind });
  }

  canPlace(
    x: number,
    y: number,
    radius: number,
    overlapRules: Record<string, number> = {},
  ): boolean {
    for (const item of this.items) {
      const factor = overlapRules[item.kind] ?? 1.0;
      const minDist = (radius + item.radius) * factor;
      if (Math.hypot(x - item.x, y - item.y) < minDist) return false;
    }
    return true;
  }
}
