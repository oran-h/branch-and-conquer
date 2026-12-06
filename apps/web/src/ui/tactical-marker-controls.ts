import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { jumpToPoint } from "../input/view-return";
import {
  MAX_TACTICAL_MARKERS,
  tacticalMarkers,
} from "../game/tactical-markers";
import { view } from "../game/session";
import { enterTargeting, registerTargeting } from "../input/targeting";
import { $ } from "./dom";

registerTargeting(
  "tactical-marker",
  () => tacticalMarkers.cancelPlacement(),
  () => tacticalMarkers.isPlacing,
);

export function tacticalMarkerMarkup(): string {
  return `<section id="tactical-marker-panel" class="tactical-marker-panel"
      aria-label="Personal tactical markers" hidden>
    <div class="tactical-marker-toolbar">
      <button id="place-tactical-marker" type="button" aria-pressed="false">
        Place marker
      </button>
      <span id="tactical-marker-count">0 / ${MAX_TACTICAL_MARKERS}</span>
    </div>
    <div id="tactical-marker-list" class="tactical-marker-list"
      role="list" aria-label="Placed markers"></div>
  </section>`;
}

export class TacticalMarkerControls {
  private readonly panel = $("tactical-marker-panel");
  private readonly placeButton = $<HTMLButtonElement>("place-tactical-marker");
  private readonly count = $("tactical-marker-count");
  private readonly list = $("tactical-marker-list");
  private lastRevision = -1;

  constructor(camera: () => BattlefieldCamera) {
    this.placeButton.addEventListener("click", () => {
      if (!this.canEdit()) return;

      if (tacticalMarkers.isPlacing) {
        tacticalMarkers.cancelPlacement();
        view.message = "Marker placement cancelled.";
      } else {
        // The last chosen targeting mode wins.
        enterTargeting("tactical-marker");

        if (tacticalMarkers.togglePlacement()) {
          view.message =
            "Click the battlefield to place a marker. Esc cancels.";
        }
      }

      this.update();
    });

    this.list.addEventListener("click", (event) => {
      const target = event.target as Element;
      const jump = target.closest<HTMLButtonElement>(
        "button[data-jump-marker-id]",
      );
      if (jump && view.started) {
        const marker = tacticalMarkers.markers.find(
          ({ id }) => id === Number(jump.dataset.jumpMarkerId),
        );
        if (marker) jumpToPoint(camera(), marker);
        return;
      }
      const button = target.closest<HTMLButtonElement>(
        "button[data-marker-id]",
      );
      if (!button || !this.canEdit()) return;

      if (tacticalMarkers.remove(Number(button.dataset.markerId))) {
        view.message = "Tactical marker removed.";
        this.update();
        this.placeButton.focus();
      }
    });

    this.update();
  }

  private canEdit(): boolean {
    return (
      view.started &&
      !view.paused &&
      !view.inspectingResult &&
      view.state.outcome === "playing"
    );
  }

  update(): void {
    this.panel.hidden = !view.started;

    const enabled = this.canEdit();
    this.placeButton.disabled =
      !enabled || (tacticalMarkers.isFull && !tacticalMarkers.isPlacing);

    this.placeButton.setAttribute(
      "aria-pressed",
      String(tacticalMarkers.isPlacing),
    );

    const label = tacticalMarkers.isPlacing ? "Cancel marker" : "Place marker";
    if (this.placeButton.textContent?.trim() !== label)
      this.placeButton.textContent = label;

    const count = `${tacticalMarkers.markers.length} / ${MAX_TACTICAL_MARKERS}`;
    if (this.count.textContent !== count) this.count.textContent = count;

    if (this.lastRevision === tacticalMarkers.revision) return;
    this.lastRevision = tacticalMarkers.revision;

    this.list.replaceChildren();

    for (const marker of tacticalMarkers.markers) {
      const item = document.createElement("div");
      item.className = "tactical-marker-item";
      item.setAttribute("role", "listitem");

      const label = document.createElement("button");
      label.type = "button";
      label.dataset.jumpMarkerId = String(marker.id);
      label.className = "tactical-marker-jump";
      label.textContent = `Flag ${marker.slot}`;
      label.title = "Jump to this flag";

      const remove = document.createElement("button");
      remove.type = "button";
      remove.dataset.markerId = String(marker.id);
      remove.setAttribute(
        "aria-label",
        `Remove tactical marker ${marker.slot}`,
      );
      remove.title = `Remove flag ${marker.slot}`;
      remove.textContent = "×";
      remove.disabled = !enabled;

      item.append(label, remove);
      this.list.append(item);
    }
  }
}
