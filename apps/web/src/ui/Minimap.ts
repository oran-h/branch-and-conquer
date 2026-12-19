import type { Battlefield, GameState, Point } from "@bac/shared";
import { AttackAlertDisplay } from "./attack-alert-display";
import { jumpToPoint } from "../input/view-return";
import { minimapFraction } from "./minimap-pointer";
import { baseBlastWarning } from "./base-blast-warning";
import { $ } from "./dom";
import { SupplyDropMinimap } from "./supply-drop-minimap";
import {
  TERRAIN_FOREST,
  TERRAIN_LAKE,
  TERRAIN_SPARSE_FOREST,
  TERRAIN_MUD,
  TERRAIN_ROCK,
  TILE,
} from "@bac/shared";
import { BASE_BLAST_RADIUS, DEFINITIONS } from "@bac/content";
import {
  chargingBaseBlasts,
  objectivesEnabled,
  sightOf,
  vantageOwner,
} from "@bac/simulation";
import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { TEAM_COLORS } from "../art/entity-textures";
import { TILE_PIXELS } from "../rendering/metrics";
import {
  CLOUD_SHROUD_COLOR,
  REMEMBERED_ALPHA,
  SHROUD_COLOR,
} from "../rendering/ShroudRenderer";
import { territorySignature } from "../rendering/TerritoryRenderer";
import { isReconContact } from "../rendering/recon-contacts";
import { drawMinimapTeamMarker } from "../rendering/team-markers";
import { settings } from "../settings";
import { tacticalMarkers } from "../game/tactical-markers";
import { flagCloth, minimapRallyFlags } from "../rendering/rally-flags";

/** Minimap pixels per battlefield tile. */
const TILE_SIZE = 4;

/**
 * Overview of the battlefield as the player knows it: the terrain and crystal
 * fields everywhere, both armies where the player sees now, ground out of
 * sight washed blue-grey (#358), and the current
 * camera view. Clicking or dragging moves the camera, and a double-click also
 * zooms in to a close-up there (#602); it never issues orders or changes the
 * selection.
 */
export class Minimap {
  private readonly context: CanvasRenderingContext2D;
  private terrain: HTMLCanvasElement | null = null;
  private terrainMap: Battlefield | null = null;
  private terrainObstacles = -1;
  private dragging = false;
  /**
   * Left presses in a row that moved the camera. A double-click zooms in only
   * when both of its presses did, so a press taken by an armed Attack move or
   * Patrol never ends in a zoom.
   */
  private cameraPresses = 0;
  private readonly alerts = new AttackAlertDisplay((at) => {
    const camera = this.camera();
    if (camera) jumpToPoint(camera, at);
  });
  private readonly blastWarning = $("base-blast-alert");
  private readonly supplyDrop = new SupplyDropMinimap();
  private lastKey = "";
  private lastDraw = 0;
  private lastTeamMarkers = false;
  private lastTacticalRevision = -1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: () => BattlefieldCamera | undefined,
    private readonly onOrder?: (destination: Point, queued: boolean) => void,
    /**
     * Offered a left-click first. Returns true when an armed targeting mode
     * (attack move, patrol) took the click as its destination, in which case
     * the camera does not move.
     */
    private readonly onTarget?: (
      destination: Point,
      queued: boolean,
    ) => boolean,
  ) {
    this.context = canvas.getContext("2d")!;
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
      if (
        e.button === 0 &&
        this.terrainMap &&
        this.onTarget?.(this.toWorld(e, this.terrainMap), e.shiftKey)
      ) {
        this.cameraPresses = 0;
        return;
      }
      if (e.button === 0) {
        this.cameraPresses++;
        this.dragging = true;
        canvas.setPointerCapture(e.pointerId);
        this.moveCamera(e);
      } else {
        this.cameraPresses = 0;
        if (e.button === 2 && this.terrainMap && this.onOrder)
          this.onOrder(this.toWorld(e, this.terrainMap), e.shiftKey);
      }
    });
    canvas.addEventListener("dblclick", (e) => {
      const presses = this.cameraPresses;
      this.cameraPresses = 0;
      if (e.button !== 0 || presses < 2) return;
      const camera = this.camera();
      if (camera && this.terrainMap)
        camera.closeUpOnScreenPoint(this.toBattlefield(e, this.terrainMap));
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

  private pointerFraction(e: MouseEvent): Point {
    return minimapFraction(
      this.canvas,
      getComputedStyle(this.canvas),
      e.clientX,
      e.clientY,
    );
  }

  /** Converts a pointer position on the minimap to a battlefield position in screen pixels at zoom 1. */
  private toBattlefield(e: MouseEvent, map: Battlefield): Point {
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
    const copper = map.id === "copper-spring";
    const alpine = map.id === "alpine-spring";
    c.fillStyle = alpine ? "#afc0c7" : copper ? "#ac7951" : "#3d5638";
    c.fillRect(0, 0, layer.width, layer.height);
    const colors: Record<number, string> = {
      [TERRAIN_ROCK]: alpine ? "#677c86" : copper ? "#703e32" : "#8b9686",
      [TERRAIN_LAKE]: alpine ? "#256976" : copper ? "#2aa9a0" : "#225a75",
      3: "#b79e76",
      [TERRAIN_FOREST]: "#244222",
      5: "#a89166",
      [TERRAIN_SPARSE_FOREST]: "#65834c",
      [TERRAIN_MUD]: "#72543a",
    };
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++) {
        const idx = y * map.width + x;
        const elev = map.elevation?.[idx] ?? 0;
        if (elev > 0) {
          c.fillStyle = "#547047";
          c.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        } else if (elev < 0) {
          c.fillStyle = "#2b412c";
          c.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
        const tile = map.terrain[idx]!;
        const color = colors[tile];
        if (color) {
          c.fillStyle = color;
          c.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
      }
    if (map.cableCar) {
      const [start, end] = map.cableCar.stations;
      const scale = TILE_SIZE / TILE;
      c.strokeStyle = "#243940";
      c.setLineDash([2, 2]);
      c.beginPath();
      c.moveTo(start.x * scale, start.y * scale);
      c.lineTo(end.x * scale, end.y * scale);
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = "#ac4d29";
      for (const { x, y } of [start, end])
        c.fillRect(x * scale - 2, y * scale - 2, 4, 4);
    }
    return layer;
  }

  /**
   * Redraws when the camera moved or the simulation advanced, and at most
   * every 100 ms otherwise, so idle frames cost nothing.
   */
  render(state: GameState, now: number): void {
    const area = this.camera()?.visibleArea();
    const view = area ? `${area.x},${area.y},${area.width}` : "";
    const teamMarkers = settings().teamMarkers;
    const sameMarkers = teamMarkers === this.lastTeamMarkers;
    const sameTacticalMarkers =
      tacticalMarkers.revision === this.lastTacticalRevision;
    // The observed state is a fresh object each frame, so compare stable
    // parts: the terrain array, the tick and a fingerprint of what is in
    // sight (sight can change without a tick, as staged in tests).
    let sight = 0;
    const visible = sightOf(state, 0);
    for (let i = 0; i < visible.length; i++)
      // i + 1, so that the first tile changes the fingerprint too.
      if (visible[i] === 1) sight = (Math.imul(sight, 31) + i + 1) | 0;
    let obstacles = 0;
    for (let i = 0; i < state.map.terrain.length; i++)
      if (state.map.terrain[i] !== 0) obstacles++;
    // Territory (#365) or Strategic Objectives can also be staged without a tick.
    const useObjectives = objectivesEnabled(state);
    const border = useObjectives
      ? state
          .objectives!.map(
            (o) =>
              `${o.owner ?? "n"}:${o.contested ? 1 : 0}:${Math.floor(o.progress / 200)}`,
          )
          .join(",")
      : state.territory
        ? territorySignature(state.territory.owner)
        : 0;
    const key = `${state.tick}|${sight}|${obstacles}|${view}|${border}`;
    const sameMap =
      this.terrainMap?.terrain === state.map.terrain &&
      obstacles === this.terrainObstacles;
    if (sameTacticalMarkers && sameMarkers && key === this.lastKey && sameMap)
      return;
    if (
      sameTacticalMarkers &&
      sameMarkers &&
      sameMap &&
      now - this.lastDraw < 100 &&
      view === this.lastKey.split("|")[3]
    )
      return;
    this.lastKey = key;
    this.lastDraw = now;
    this.lastTeamMarkers = teamMarkers;
    this.lastTacticalRevision = tacticalMarkers.revision;
    const map = state.map,
      c = this.context;
    if (!sameMap) {
      this.terrain = this.drawTerrain(map);
      this.terrainMap = map;
      this.terrainObstacles = obstacles;
      this.canvas.width = this.terrain.width;
      this.canvas.height = this.terrain.height;
      // The stylesheet sizes the canvas from this ratio so every map keeps its
      // proportions and still fills the dock (#786).
      this.canvas.style.setProperty(
        "--minimap-ratio",
        String(this.terrain.width / this.terrain.height),
      );
    }
    const toMini = TILE_SIZE / TILE;
    c.drawImage(this.terrain!, 0, 0);

    // Legacy tile-territory wash is retired globally under Strategic Objective Control.

    for (const trench of state.trenches) {
      c.fillStyle = "#4b3826";
      c.fillRect(
        trench.tileX * TILE_SIZE,
        trench.tileY * TILE_SIZE,
        TILE_SIZE,
        TILE_SIZE,
      );
    }

    for (const deposit of map.deposits) {
      if (deposit.salvage) {
        // A salvage pile: an amber square, unlike a field's green dot or rich violet diamond.
        const x = deposit.x * toMini,
          y = deposit.y * toMini;
        c.fillStyle = "#d9a441";
        c.fillRect(x - 2.5, y - 2.5, 5, 5);
        c.strokeStyle = "#2a2014";
        c.lineWidth = 1;
        c.strokeRect(x - 2.5, y - 2.5, 5, 5);
        continue;
      }
      const dx = deposit.x * toMini;
      const dy = deposit.y * toMini;
      if (deposit.tier === "rich") {
        // Violet diamond distinguishes rich crystal fields by both shape and color (#300).
        c.fillStyle = deposit.amount > 0 ? "#c084fc" : "#6d7b63";
        c.strokeStyle = "#0b1410";
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(dx, dy - 4);
        c.lineTo(dx + 4, dy);
        c.lineTo(dx, dy + 4);
        c.lineTo(dx - 4, dy);
        c.closePath();
        c.fill();
        c.stroke();
      } else {
        c.fillStyle = deposit.amount > 0 ? "#d4ec8c" : "#6d7b63";
        c.beginPath();
        c.arc(dx, dy, 3, 0, Math.PI * 2);
        c.fill();
      }
    }

    for (const vp of map.vantagePoints ?? []) {
      const owner = vantageOwner(state, vp);
      const vx = vp.x * toMini;
      const vy = vp.y * toMini;
      c.fillStyle = owner !== null ? TEAM_COLORS[owner] : "#d8cfb0";
      c.strokeStyle = "#0b1410";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(vx, vy - 3.5);
      c.lineTo(vx + 3.5, vy);
      c.lineTo(vx, vy + 3.5);
      c.lineTo(vx - 3.5, vy);
      c.closePath();
      c.fill();
      c.stroke();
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
      if (entity.tunnel) {
        c.strokeStyle = TEAM_COLORS[entity.owner];
        c.strokeRect(x - 2, y - 2, 4, 4);
        continue;
      }
      if (building) {
        c.fillRect(x - 5, y - 5, 10, 10);
        c.strokeStyle = "#0b1410";
        c.lineWidth = 1;
        c.strokeRect(x - 5, y - 5, 10, 10);
      } else c.fillRect(x - 1.5, y - 1.5, 3, 3);
    }

    // Ground out of sight: the minimap follows the same fog as the field,
    // with live sight a translucent wash, so the terrain still shows
    // through; without it, opaque like the clouds over unexplored ground.
    c.fillStyle = state.liveSight ? SHROUD_COLOR : CLOUD_SHROUD_COLOR;
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++)
        if (visible[y * map.width + x] !== 1)
          c.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);

    if (useObjectives) {
      const specs = map.objectives!;
      const objs = state.objectives!;
      for (let i = 0; i < specs.length; i++) {
        const spec = specs[i]!;
        const obj = objs[i];
        if (!obj) continue;
        const ox = spec.x * toMini;
        const oy = spec.y * toMini;
        const color = obj.owner !== null ? TEAM_COLORS[obj.owner] : "#cbd5e1";
        if (obj.contested) {
          c.strokeStyle = "#f59e0b";
          c.lineWidth = 2;
          c.beginPath();
          c.arc(ox, oy, 7, 0, Math.PI * 2);
          c.stroke();
        }
        c.fillStyle = color;
        c.strokeStyle = "#0b1410";
        c.lineWidth = 1.5;
        c.beginPath();
        if (obj.owner === null) {
          c.moveTo(ox, oy - 5);
          c.lineTo(ox + 5, oy);
          c.lineTo(ox, oy + 5);
          c.lineTo(ox - 5, oy);
          c.closePath();
        } else if (obj.owner === 0) {
          c.arc(ox, oy, 4.5, 0, Math.PI * 2);
        } else {
          for (let k = 0; k < 6; k++) {
            const a = (Math.PI / 3) * k - Math.PI / 6;
            const px = ox + Math.cos(a) * 5;
            const py = oy + Math.sin(a) * 5;
            if (k === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
          c.closePath();
        }
        c.fill();
        c.stroke();
      }
    }

    // Enemy buildings remembered where last seen, faded as on the field.
    c.globalAlpha = REMEMBERED_ALPHA;
    for (const building of state.rememberedBuildings[0] ?? []) {
      const x = building.x * toMini,
        y = building.y * toMini;
      if (teamMarkers) drawMinimapTeamMarker(c, building.owner, x, y, 5);
      else {
        c.fillStyle = TEAM_COLORS[building.owner];
        c.fillRect(x - 5, y - 5, 10, 10);
      }
    }
    c.globalAlpha = 1;

    // Recon contacts (#370): enemies a recon drone sees on ground out of the
    // player's own sight are drawn again over the shroud or wash, ringed,
    // while they are seen.
    for (const entity of state.entities) {
      if (!isReconContact(state, entity)) continue;
      const x = entity.x * toMini,
        y = entity.y * toMini;
      c.fillStyle = TEAM_COLORS[entity.owner];
      c.fillRect(x - 2, y - 2, 4, 4);
      c.strokeStyle = "#f4f7f2";
      c.lineWidth = 1;
      c.strokeRect(x - 3, y - 3, 6, 6);
    }

    // Draw personal flags after the fog overlay. Flags are player
    // annotations; they never expose units or unexplored terrain.
    for (const marker of tacticalMarkers.markers) {
      const x = marker.x * toMini;
      const y = marker.y * toMini;

      c.strokeStyle = "#18251b";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x - 3, y + 4);
      c.lineTo(x - 3, y - 5);
      c.stroke();

      c.fillStyle = "#f6d16d";
      c.beginPath();
      c.moveTo(x - 3, y - 5);
      c.lineTo(x + 6, y - 2);
      c.lineTo(x - 3, y + 1);
      c.closePath();
      c.fill();
    }

    // Category rally points (#544), so the player sees where each gathers.
    for (const flag of minimapRallyFlags(state)) {
      const x = flag.point.x * toMini;
      const y = flag.point.y * toMini;
      c.strokeStyle = "#18251b";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x - 3, y + 4);
      c.lineTo(x - 3, y - 5);
      c.stroke();
      c.fillStyle = `#${flag.color.toString(16).padStart(6, "0")}`;
      c.beginPath();
      flagCloth(flag.shape, 9).forEach(([dx, dy], k) =>
        k ? c.lineTo(x - 3 + dx, y - 5 + dy) : c.moveTo(x - 3 + dx, y - 5 + dy),
      );
      c.closePath();
      c.fill();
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
    // A charging Base Blast's danger zone, so it is seen from anywhere.
    for (const blast of chargingBaseBlasts(state)) {
      const hq = state.entities.find((e) => e.id === blast.headquartersId);
      if (!hq) continue;
      c.fillStyle = "rgba(224, 64, 44, 0.3)";
      c.strokeStyle = "#ff7a5c";
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(
        hq.x * toMini,
        hq.y * toMini,
        BASE_BLAST_RADIUS * toMini,
        0,
        Math.PI * 2,
      );
      c.fill();
      c.stroke();
    }

    this.supplyDrop.draw(c, state, toMini);
    this.alerts.draw(c, state, toMini);
    const warning = baseBlastWarning(state);
    if (this.blastWarning.textContent !== warning)
      this.blastWarning.textContent = warning;
  }
}
