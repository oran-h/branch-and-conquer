import type Phaser from "phaser";
import { FOOTPRINT, isBuildingKind } from "@bac/content";
import type { BattleEvent, GameState, Point } from "@bac/shared";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";

type Delivery = BattleEvent & { type: "delivered" };
const isDelivery = (e: BattleEvent): e is Delivery => e.type === "delivered";
const TRANSFER_TICKS = 10;
const LABEL_TICKS = 26;

/** The intake faces the approaching vehicle, on the receiving building's nearest edge. */
export function receivingDock(event: Delivery): Point {
  const dx = (event.from.x - event.to.x) * scale;
  const dy = (event.from.y - event.to.y) * scale;
  const kind = event.receiverKind ?? "headquarters";
  const footprint = isBuildingKind(kind) ? FOOTPRINT[kind] : 0;
  const edge = (footprint + 0.35) * TILE_PIXELS;
  const ratio = Math.min(1, edge / (Math.max(Math.abs(dx), Math.abs(dy)) || 1));
  return {
    x: event.to.x * scale + dx * ratio,
    y: event.to.y * scale + dy * ratio - 6,
  };
}

function drawTransfer(
  g: Phaser.GameObjects.Graphics,
  event: Delivery,
  dock: Point,
  age: number,
  reduced: boolean,
): void {
  if (age >= TRANSFER_TICKS) return;
  const fade = 1 - age / TRANSFER_TICKS;
  g.lineStyle(2, 0xdfefab, fade);
  g.strokeEllipse(dock.x, dock.y, 12, 5);
  if (reduced) return;
  for (let shard = 0; shard < 3; shard++) {
    const t = Math.max(0, Math.min(1, (age - shard) / (TRANSFER_TICKS - 3)));
    if (t === 1) continue;
    const x = (event.from.x * scale + (shard - 1) * 3) * (1 - t) + dock.x * t;
    const y =
      (event.from.y * scale - 7) * (1 - t) +
      dock.y * t -
      8 * Math.sin(t * Math.PI);
    g.fillStyle(0x83ad65, 1);
    g.fillTriangle(x - 3, y, x + 3, y, x, y + 4);
    g.fillStyle(0xe1f2b4, 1);
    g.fillTriangle(x - 3, y, x, y - 5, x + 3, y);
  }
}

export class DeliveryEffects {
  private readonly labels = new Map<string, Phaser.GameObjects.Text>();
  private readonly motion = globalThis.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  );

  constructor(private readonly scene: Phaser.Scene) {}

  render(
    state: Pick<GameState, "events" | "tick">,
    g: Phaser.GameObjects.Graphics,
    interpolation: number,
  ): void {
    if (!state.events.length && this.labels.size === 0) return;
    const visible = new Set<string>();
    const reduced = this.motion?.matches ?? false;
    for (const event of state.events) {
      if (!isDelivery(event)) continue;
      // Events are recorded on the tick just completed.
      const age = Math.max(0, state.tick - 1 + interpolation - event.tick);
      if (age >= LABEL_TICKS) continue;
      const dock = receivingDock(event);
      drawTransfer(g, event, dock, age, reduced);
      if (!event.amount || event.amount < 0) continue;
      const key = `${event.tick}/${event.entityId}`;
      visible.add(key);
      let label = this.labels.get(key);
      if (!label) {
        const text = this.scene.add
          .text(0, 0, `+${event.amount}`, {
            fontFamily: '"Barlow Condensed", sans-serif',
            fontSize: "17px",
            fontStyle: "bold",
            color: "#edffc2",
            stroke: "#16271b",
            strokeThickness: 3,
          })
          .setOrigin(0.5, 1)
          .setDepth(10001);
        // Neighboring intakes can project a few pixels apart. Move the new
        // amount up until its actual text bounds clear the earlier payouts.
        const nearby = [...this.labels.values()].filter(
          (other) =>
            Math.abs(other.x - dock.x) < (other.width + text.width) / 2 + 3,
        );
        let bottom = dock.y - 8;
        for (const other of nearby.sort((a, b) => b.y - a.y)) {
          if (
            bottom > other.y - other.height - 3 &&
            bottom - text.height < other.y + 3
          )
            bottom = other.y - other.height - 3;
        }
        text.setPosition(dock.x, bottom);
        this.labels.set(key, text);
        label = text;
      }
      label.setAlpha(Math.min(1, (LABEL_TICKS - age) / 5));
    }
    for (const [key, label] of this.labels) {
      if (!visible.has(key)) {
        label.destroy();
        this.labels.delete(key);
      }
    }
  }

  reset(): void {
    for (const label of this.labels.values()) label.destroy();
    this.labels.clear();
  }
}
