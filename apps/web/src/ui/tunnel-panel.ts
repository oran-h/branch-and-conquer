import {
  DEFINITIONS,
  TUNNEL_SPEED_PERCENT,
  TUNNEL_TILE_COST,
  tunnelLength,
} from "@bac/content";
import { TILE, TICKS_PER_SECOND } from "@bac/shared";
import { tunnelOpen, tunnelReadiness, tunnelQuote } from "@bac/simulation";
import { observed, view } from "../game/session";
import {
  placingTunnel,
  toggleTunnelPlacement,
  tunnelPlacement,
} from "../input/tunnels";
import { $, escapeHtml } from "./dom";

const TUNNEL_ART = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M10 50V30a22 22 0 0144 0v20h-9V31a13 13 0 00-26 0v19H10z" fill="#6f7a68" stroke="#c8d4be" stroke-width="2" stroke-linejoin="round"/><path d="M22 50V32a10 10 0 0120 0v18H22z" fill="#121814"/><path d="M25 50l4-10h6l4 10" fill="none" stroke="#d8c084" stroke-width="2" stroke-dasharray="3 2"/></svg>`;

export function tunnelMarkup(): string {
  return `<button id="build-tunnel" class="production-button" type="button" aria-label="Build shared tunnel, ${TUNNEL_TILE_COST} credits per block" aria-pressed="false" hidden><span class="unit-symbol" aria-hidden="true">${TUNNEL_ART}</span><strong>Tunnel</strong><span class="unit-meta"><span class="unit-cost">◆ ${TUNNEL_TILE_COST}</span><span class="unit-time">/block</span></span></button>`;
}

export function bindTunnelControls(): void {
  $("build-tunnel").addEventListener("click", toggleTunnelPlacement);
}

export function updateTunnelPanel(): void {
  const state = observed();
  const button = $<HTMLButtonElement>("build-tunnel");
  button.hidden = view.state.mode === "naval";
  const ready = tunnelReadiness(view.state, 0);
  button.disabled =
    !view.started ||
    view.paused ||
    view.state.outcome !== "playing" ||
    (!placingTunnel() && !ready.ok);
  button.setAttribute("aria-pressed", String(placingTunnel()));
  button.title = ready.ok
    ? "Choose two entrances. Only Sentinels and Medics may enter; the enemy can use your tunnel too."
    : ready.reason;
  const panel = $("tunnel-panel");
  panel.hidden = !view.started || (!state.tunnels.length && !placingTunnel());
  if (panel.hidden) return;
  const { start, hover } = tunnelPlacement();
  const quote =
    start && hover ? tunnelQuote(view.state, 0, start, hover) : undefined;
  let markup = `<h2>Shared tunnels</h2><p>Sentinel / Medic only · ${TUNNEL_SPEED_PERCENT}% speed · enemies may enter</p>`;
  if (placingTunnel())
    markup += `<p id="tunnel-quote">${quote?.ok && "cost" in quote ? `${quote.tiles} blocks × ${TUNNEL_TILE_COST} = ${quote.cost} credits · ${quote.buildTicks / TICKS_PER_SECOND}s build` : "Choose two legal entrances to see the total price."}</p>`;
  for (const t of state.tunnels) {
    const first = t.route[0]!,
      last = t.route.at(-1)!;
    const estimatedSeconds = (["soldier", "medic"] as const).map((kind) =>
      (
        (Math.ceil(
          tunnelLength(t.route) /
            Math.max(
              1,
              Math.floor(
                (DEFINITIONS[kind].movement!.speed * TUNNEL_SPEED_PERCENT) /
                  100,
              ),
            ),
        ) +
          1) /
        TICKS_PER_SECOND
      ).toFixed(1),
    );
    const estimate =
      estimatedSeconds[0] === estimatedSeconds[1]
        ? `${estimatedSeconds[0]}s`
        : `${estimatedSeconds[0]}s Sentinel / ${estimatedSeconds[1]}s Medic`;
    const units = state.entities.filter(
      (e) => e.tunnel?.id === t.id && e.health > 0,
    );
    const fighting = state.events.some(
      (e) =>
        e.tunnelId === t.id &&
        e.type === "shot" &&
        view.state.tick - e.tick < 20,
    );
    const remaining = Math.max(
      ...t.entrances.map(
        (id) => view.state.entities.find((e) => e.id === id)?.construction ?? 0,
      ),
    );
    const status = t.collapsed
      ? "Collapsed · returning survivors"
      : remaining
        ? `Building · ${Math.ceil(remaining / TICKS_PER_SECOND)} s · protected from enemy attacks`
        : fighting
          ? "Fighting underground"
          : tunnelOpen(view.state, t)
            ? "Open · shared access"
            : "Closed";
    markup += `<div class="tunnel-summary" data-tunnel-id="${t.id}"><strong>${t.owner === 0 ? "Blue" : "Red"}-built tunnel · shared</strong><p>${escapeHtml(status)} · ${t.route.length - 2} blocks · ${t.cost} credits · ${units.length} inside</p>`;
    markup += `<p>(${Math.floor(first.x / TILE)},${Math.floor(first.y / TILE)}) ↔ (${Math.floor(last.x / TILE)},${Math.floor(last.y / TILE)}) · ~${escapeHtml(estimate)} underground. Approach, fighting and exit queues add time.</p>`;
    for (const e of units.slice(0, 3)) {
      const transit = e.tunnel!;
      const left =
        transit.entry === 0
          ? tunnelLength(t.route) - transit.progress
          : transit.progress;
      const seconds = Math.ceil(
        left /
          Math.max(
            1,
            Math.floor(
              (DEFINITIONS[e.kind].movement!.speed * TUNNEL_SPEED_PERCENT) /
                100,
            ),
          ) /
          TICKS_PER_SECOND,
      );
      markup += `<p class="tunnel-traveler">${e.owner === 0 ? "Blue" : "Red"} ${escapeHtml(DEFINITIONS[e.kind].name)} · ${Math.max(0, e.health)} HP · ${t.collapsed ? "Waiting for space at original entrance" : left === 0 ? "Waiting for exit" : `~${seconds} s to exit, excluding combat/waiting`}</p>`;
    }
    if (units.length > 3)
      markup += `<p>+${units.length - 3} more underground</p>`;
    markup += "</div>";
  }
  if (panel.innerHTML !== markup) panel.innerHTML = markup;
}
