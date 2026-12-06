import {
  TILE,
  TICKS_PER_SECOND,
  type Point,
  type TunnelTile,
} from "@bac/shared";
import { tunnelReadiness, tunnelQuote, siteCheck } from "@bac/simulation";
import { issue, refuse, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

let active = false;
let start: TunnelTile | undefined;
let hover: TunnelTile | undefined;

export function cancelTunnelPlacement(): void {
  active = false;
  start = hover = undefined;
}
registerTargeting("tunnel", cancelTunnelPlacement, placingTunnel);

export function placingTunnel(): boolean {
  if (
    active &&
    (!view.started || view.paused || view.state.outcome !== "playing")
  )
    cancelTunnelPlacement();
  return active;
}

export function tunnelPlacement() {
  return { active: placingTunnel(), start, hover };
}

export function toggleTunnelPlacement(): void {
  if (placingTunnel()) {
    cancelTunnelPlacement();
    view.message = "Tunnel construction cancelled.";
    return;
  }
  const ready = tunnelReadiness(view.state, 0);
  if (!view.started || view.paused || !ready.ok) {
    if (!ready.ok) refuse(ready.reason);
    return;
  }
  enterTargeting("tunnel");
  active = true;
  view.message =
    "Choose a tunnel entrance near headquarters. Both sides can use it. Escape or right click cancels.";
}

export function updateTunnelHover(world: Point | undefined): void {
  if (!placingTunnel()) return;
  hover = world
    ? { tileX: Math.floor(world.x / TILE), tileY: Math.floor(world.y / TILE) }
    : undefined;
  if (!hover) return;
  if (!start) {
    const site = siteCheck(
      view.state,
      0,
      "tunnel-entrance",
      hover.tileX,
      hover.tileY,
    );
    view.message = site.ok
      ? "Click the first entrance. Tunnel costs 20 credits per underground block."
      : site.reason;
  } else {
    const quote = tunnelQuote(view.state, 0, start, hover);
    view.message =
      quote.ok && "cost" in quote
        ? `${quote.tiles} underground blocks · ${quote.cost} credits · ${quote.buildTicks / TICKS_PER_SECOND}s build. Click to build. Shared with the opponent.`
        : quote.ok
          ? "Choose the opposite entrance."
          : quote.reason;
  }
}

export function handleTunnelPlacementClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  if (!placingTunnel()) return false;
  if (button === 2) {
    cancelTunnelPlacement();
    view.message = "Tunnel construction cancelled.";
  } else if (button === 0 && !dragged) {
    const tile = {
      tileX: Math.floor(destination.x / TILE),
      tileY: Math.floor(destination.y / TILE),
    };
    if (!start) {
      const site = siteCheck(
        view.state,
        0,
        "tunnel-entrance",
        tile.tileX,
        tile.tileY,
      );
      if (!site.ok) refuse(site.reason);
      else {
        start = tile;
        view.message =
          "Choose the opposite entrance to preview the total price.";
      }
    } else {
      const quote = tunnelQuote(view.state, 0, start, tile);
      if (issue({ type: "build-tunnel", start, end: tile })) {
        cancelTunnelPlacement();
        view.message =
          quote.ok && "buildTicks" in quote
            ? `Shared tunnel building for ${quote.buildTicks / TICKS_PER_SECOND}s. Both entrances are protected from enemy attacks until finished.`
            : "Shared tunnel construction ordered.";
      }
    }
  }
  return true;
}
