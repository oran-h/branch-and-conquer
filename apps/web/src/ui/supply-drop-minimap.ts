import type { GameState } from "@bac/shared";
import { SUPPLY_DROP, tileCenter } from "@bac/content";
import { supplyDropKind } from "@bac/simulation";
import { TEAM_COLORS } from "../art/entity-textures";
import { supplyDropDisplay } from "../game/supply-drop-display";
import { SupplyDropAlert } from "./supply-drop-alert";

const GOLD = "#ffcf5a";

/**
 * The supply crate on the minimap: a gold ring for an announced landing and
 * a filled crate inside its capture ring once it has landed. The ring tells
 * the landed states apart by shape as well as colour: solid gold when open,
 * dashed white when contested, and the holder's arc growing with the hold.
 * A healing crate (#421) carries a white cross. Also keeps the supply
 * status line current, since both follow the same redraws.
 */
export class SupplyDropMinimap {
  private readonly alert = new SupplyDropAlert();

  draw(c: CanvasRenderingContext2D, state: GameState, scale: number): void {
    this.alert.update(state);
    const drop = state.supplyDrop;
    if (!drop) return;
    const display = supplyDropDisplay(state);
    const centre = tileCenter(drop.tileX, drop.tileY);
    const x = centre.x * scale,
      y = centre.y * scale,
      radius = SUPPLY_DROP.radius * scale;
    c.save();
    c.lineWidth = 2;
    c.strokeStyle = "#0b1410";
    c.beginPath();
    c.arc(x, y, radius + 1, 0, 2 * Math.PI);
    c.stroke();
    if (display.kind === "contested") {
      c.strokeStyle = "#ffffff";
      c.setLineDash([2, 2]);
      c.beginPath();
      c.arc(x, y, radius, 0, 2 * Math.PI);
      c.stroke();
      c.setLineDash([]);
    } else if (display.kind === "held") {
      // A faint track for the rest of the hold, the arc clockwise from the top.
      const start = -Math.PI / 2;
      c.strokeStyle = TEAM_COLORS[display.holder];
      c.globalAlpha = 0.4;
      c.lineWidth = 1;
      c.beginPath();
      c.arc(x, y, radius, 0, 2 * Math.PI);
      c.stroke();
      c.globalAlpha = 1;
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(
        x,
        y,
        radius,
        start,
        start +
          (2 * Math.PI * Math.max(1, display.progress)) /
            SUPPLY_DROP.captureTicks,
      );
      c.stroke();
    } else {
      c.strokeStyle = GOLD;
      c.beginPath();
      c.arc(x, y, radius, 0, 2 * Math.PI);
      c.stroke();
    }
    c.fillStyle = GOLD;
    if (state.tick < drop.landTick) c.fillRect(x - 1, y - 1, 2, 2);
    else {
      c.fillRect(x - 2.5, y - 2.5, 5, 5);
      c.strokeStyle = "#3a2a12";
      c.lineWidth = 1;
      c.strokeRect(x - 2.5, y - 2.5, 5, 5);
    }
    if (supplyDropKind(drop) === "healing") {
      c.fillStyle = "#ffffff";
      c.fillRect(x - 2.5, y - 0.75, 5, 1.5);
      c.fillRect(x - 0.75, y - 2.5, 1.5, 5);
    }
    c.restore();
  }
}
