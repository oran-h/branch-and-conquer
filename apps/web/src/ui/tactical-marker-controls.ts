import { tacticalMarkers } from "../game/tactical-markers";
import { view } from "../game/session";
import { enterTargeting, registerTargeting } from "../input/targeting";
import { $ } from "./dom";

registerTargeting("tactical-marker", () => tacticalMarkers.cancelPlacement());

export function tacticalMarkerMarkup(): string {
  return `<section id="tactical-marker-panel" class="tactical-marker-panel"
      aria-label="Personal tactical markers" hidden>
    <div class="tactical-marker-toolbar">
      <button id="place-tactical-marker" type="button" aria-pressed="false">
        Place marker
      </button>
      <span id="tactical-marker-count">0 / 5</span>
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

  constructor() {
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
      const button = (event.target as Element).closest<HTMLButtonElement>(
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

    const count = `${tacticalMarkers.markers.length} / 5`;
    if (this.count.textContent !== count) this.count.textContent = count;

    if (this.lastRevision === tacticalMarkers.revision) return;
    this.lastRevision = tacticalMarkers.revision;

    this.list.replaceChildren();

    tacticalMarkers.markers.forEach((marker, index) => {
      const item = document.createElement("div");
      item.className = "tactical-marker-item";
      item.setAttribute("role", "listitem");

      const label = document.createElement("span");
      label.textContent = `Flag ${index + 1}`;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.dataset.markerId = String(marker.id);
      remove.setAttribute("aria-label", `Remove tactical marker ${index + 1}`);
      remove.title = `Remove flag ${index + 1}`;
      remove.textContent = "×";
      remove.disabled = !enabled;

      item.append(label, remove);
      this.list.append(item);
    });
  }
}
