import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import {
  CONTROL_GROUP_SLOTS,
  controlGroupSummaries,
  controlGroupsActive,
  recallControlGroup,
} from "../input/control-groups";
import { jumpToGroup } from "../input/view-return";
import { $ } from "./dom";
import { keyShortcuts } from "./key-hint";

/** Markup for the control group bar shown along the bottom of the battlefield. */
export function controlGroupBar(): string {
  return `<div id="control-groups" class="control-groups" role="group" aria-label="Control groups" hidden>${CONTROL_GROUP_SLOTS.map(
    (slot) =>
      `<button id="control-group-${slot}" class="control-group" data-slot="${slot}"${keyShortcuts(String(slot))} hidden><kbd>${slot}</kbd><strong></strong></button>`,
  ).join("")}</div>`;
}

/**
 * Shows each saved group's key and unit count; clicking one selects it, and
 * clicking it again quickly also centres the camera on it, like its key.
 */
export class ControlGroupPanel {
  private rendered = "";
  constructor(camera: () => BattlefieldCamera | undefined) {
    $("control-groups").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>(
        "[data-slot]",
      );
      if (!button) return;
      const focus = recallControlGroup(
        Number(button.dataset.slot),
        event.timeStamp,
      );
      const battlefield = camera();
      if (focus && battlefield) jumpToGroup(battlefield, focus);
    });
  }
  update(): void {
    const groups = controlGroupSummaries();
    // Clicks follow the keyboard rule: no effect unless the match is running.
    const active = controlGroupsActive();
    // Rebuilding labels every frame is unnecessary; update only on change.
    const key = JSON.stringify([groups, active]);
    if (key === this.rendered) return;
    this.rendered = key;
    $("control-groups").hidden = groups.length === 0;
    for (const slot of CONTROL_GROUP_SLOTS) {
      const group = groups.find((g) => g.slot === slot);
      const button = $<HTMLButtonElement>(`control-group-${slot}`);
      button.hidden = !group;
      button.disabled = !active;
      if (!group) continue;
      const label = `Group ${slot}: ${group.description}. Press ${slot} to select, twice to centre on it.`;
      button.querySelector("strong")!.textContent = String(group.count);
      button.title = label;
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", String(group.selected));
    }
  }
}
