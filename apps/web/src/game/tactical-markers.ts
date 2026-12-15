import { TILE, type Point } from "@bac/shared";

export const MAX_TACTICAL_MARKERS = 5;

export interface TacticalMarker extends Point {
  readonly id: number;
  readonly slot: number;
}

/**
 * Player-local tactical notes. These do not affect the simulation,
 * unit orders, exploration, or the serialized match state.
 */
export class TacticalMarkers {
  private entries: TacticalMarker[] = [];
  private nextId = 1;
  private placing = false;
  private version = 0;

  get markers(): readonly TacticalMarker[] {
    return this.entries;
  }

  get isPlacing(): boolean {
    return this.placing;
  }

  get revision(): number {
    return this.version;
  }

  get isFull(): boolean {
    return this.entries.length >= MAX_TACTICAL_MARKERS;
  }

  togglePlacement(): boolean {
    if (this.placing) {
      this.placing = false;
      return false;
    }
    if (this.isFull) return false;
    this.placing = true;
    return true;
  }

  cancelPlacement(): void {
    this.placing = false;
  }

  private nextFreeSlot(): number | null {
    const used = new Set(this.entries.map((marker) => marker.slot));
    for (let slot = 1; slot <= MAX_TACTICAL_MARKERS; slot++) {
      if (!used.has(slot)) return slot;
    }
    return null;
  }

  place(
    point: Point,
    map: { width: number; height: number },
  ): TacticalMarker | null {
    if (!this.placing || this.isFull) return null;

    if (
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      point.x < 0 ||
      point.y < 0 ||
      point.x >= map.width * TILE ||
      point.y >= map.height * TILE
    ) {
      return null;
    }

    const slot = this.nextFreeSlot();
    if (slot === null) return null;

    const marker = {
      id: this.nextId++,
      slot,
      x: point.x,
      y: point.y,
    };

    this.entries = [...this.entries, marker];
    this.placing = false;
    this.version++;
    return marker;
  }

  remove(id: number): boolean {
    const next = this.entries.filter((marker) => marker.id !== id);
    if (next.length === this.entries.length) return false;

    this.entries = next;
    this.version++;
    return true;
  }

  reset(): void {
    this.entries = [];
    this.nextId = 1;
    this.placing = false;
    this.version++;
  }
}

export const tacticalMarkers = new TacticalMarkers();
