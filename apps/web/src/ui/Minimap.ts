import type { Battlefield, GameState, Point } from "@bac/shared";
import { AttackAlertDisplay } from "./attack-alert-display";
import { TILE } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { TEAM_COLORS } from "../art/entity-textures";
import { TILE_PIXELS } from "../rendering/metrics";
import { drawMinimapTeamMarker } from "../rendering/team-markers";
import { settings } from "../settings";

/** Minimap pixels per battlefield tile. */
const TILE_SIZE = 4;

/**
 * Overview of the whole battlefield: terrain, crystals, both armies, and the
 * current camera view. Clicking or dragging moves the camera; it never
 * issues orders or changes the selection.
 */
export class Minimap {
  private readonly context: CanvasRenderingContext2D;
  private terrain: HTMLCanvasElement | null = null;
  private terrainMap: Battlefield | null = null;
  private dragging = false;
  private readonly alerts = new AttackAlertDisplay();
  private lastKey = "";
  private lastDraw = 0;
  private lastTeamMarkers = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: () => BattlefieldCamera | undefined,
    private readonly onOrder?: (destination: Point, queued: boolean) => void,
  ) {
    this.context = canvas.getContext("2d")!;
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button === 0) {
        this.dragging = true;
        canvas.setPointerCapture(e.pointerId);
        this.moveCamera(e);
      } else if (e.button === 2 && this.terrainMap && this.onOrder) {
        this.onOrder(this.toWorld(e, this.terrainMap), e.shiftKey);
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (this.dragging) this.moveCamera(e);
    });
    const stop = (e: PointerEvent) => {
      this.dragging = false;
      if (canvas.hasPointerCapture(e.pointerId))
        canvas.releasePointerCapture(e.pointerId);
    };
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
  }

  private pointerFraction(e: PointerEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }

  /** Converts a pointer position on the minimap to a battlefield position in screen pixels at zoom 1. */
  private toBattlefield(e: PointerEvent, map: Battlefield): Point {
    const f = this.pointerFraction(e);
    return {
      x: f.x * map.width * TILE_PIXELS,
      y: f.y * map.height * TILE_PIXELS,
    };
  }

  /** Converts a pointer position on the minimap to an integer simulation world point. */
  private toWorld(e: PointerEvent, map: Battlefield): Point {
    const f = this.pointerFraction(e);
    return {
      x: Math.min(map.width * TILE - 1, Math.round(f.x * map.width * TILE)),
      y: Math.min(map.height * TILE - 1, Math.round(f.y * map.height * TILE)),
    };
  }

  private moveCamera(e: PointerEvent): void {
    const camera = this.camera();
    if (!camera) return;
    // The map comes from the latest render; it is fixed for a match.
    if (this.terrainMap)
      camera.centerOnScreenPoint(this.toBattlefield(e, this.terrainMap));
  }

  private drawTerrain(map: Battlefield): HTMLCanvasElement {
    const layer = document.createElement("canvas");
    layer.width = map.width * TILE_SIZE;
    layer.height = map.height * TILE_SIZE;
    const c = layer.getContext("2d")!;
    c.fillStyle = "#3d5638";
    c.fillRect(0, 0, layer.width, layer.height);
    c.fillStyle = "#8b9686";
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++)
        if (map.terrain[y * map.width + x] !== 0)
          c.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    return layer;
  }

  /**
   * Redraws when the camera moved or the simulation advanced, and at most
   * every 100 ms otherwise, so idle frames cost nothing.
   */
  render(state: GameState, now: number): void {
    const area = this.camera()?.visibleArea();
    const teamMarkers = settings().teamMarkers;
    const sameMarkers = teamMarkers === this.lastTeamMarkers;
    const key = `${state.tick}|${area ? `${area.x},${area.y},${area.width}` : ""}`;
    if (sameMarkers && key === this.lastKey && this.terrainMap === state.map)
      return;
    if (
      sameMarkers &&
      this.terrainMap === state.map &&
      now - this.lastDraw < 100 &&
      key.split("|")[1] === this.lastKey.split("|")[1]
    )
      return;
    this.lastKey = key;
    this.lastDraw = now;
    this.lastTeamMarkers = teamMarkers;
    const map = state.map,
      c = this.context;
    if (this.terrainMap !== map) {
      this.terrain = this.drawTerrain(map);
      this.terrainMap = map;
      this.canvas.width = this.terrain.width;
      this.canvas.height = this.terrain.height;
    }
    const toMini = TILE_SIZE / TILE;
    c.drawImage(this.terrain!, 0, 0);

    for (const deposit of map.deposits) {
      c.fillStyle = deposit.amount > 0 ? "#d4ec8c" : "#6d7b63";
      c.beginPath();
      c.arc(deposit.x * toMini, deposit.y * toMini, 3, 0, Math.PI * 2);
      c.fill();
    }

    for (const entity of state.entities) {
      const x = entity.x * toMini,
        y = entity.y * toMini;
      const building = DEFINITIONS[entity.kind].category === "building";
      if (teamMarkers) {
        drawMinimapTeamMarker(c, entity.owner, x, y, building ? 5 : 2.5);
        continue;
      }
      c.fillStyle = TEAM_COLORS[entity.owner];
      if (building) {
        c.fillRect(x - 5, y - 5, 10, 10);
        c.strokeStyle = "#0b1410";
        c.lineWidth = 1;
        c.strokeRect(x - 5, y - 5, 10, 10);
      } else c.fillRect(x - 1.5, y - 1.5, 3, 3);
    }

    const camera = this.camera();
    if (camera) {
      const area = camera.visibleArea(),
        toMiniScreen = TILE_SIZE / TILE_PIXELS;
      const x = Math.max(0, area.x * toMiniScreen),
        y = Math.max(0, area.y * toMiniScreen),
        right = Math.min(
          this.canvas.width,
          (area.x + area.width) * toMiniScreen,
        ),
        bottom = Math.min(
          this.canvas.height,
          (area.y + area.height) * toMiniScreen,
        );
      c.strokeStyle = "#f2f7e8";
      c.lineWidth = 1;
      c.strokeRect(x + 0.5, y + 0.5, right - x - 1, bottom - y - 1);
    }
    this.alerts.draw(c, state, toMini);
  }
}
