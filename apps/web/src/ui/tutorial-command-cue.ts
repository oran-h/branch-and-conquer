import { TUTORIAL_KINDS, type TutorialStep } from "@bac/computer-ai";
import { headquarters } from "@bac/simulation";
import { view } from "../game/session";
import { placingBuilding } from "../input/building";
import { targetingAirstrike } from "../input/airstrike";
import { productionGroupOf } from "./production-groups";

/** A visual hint, independent of keyboard focus and of simulation state. */
export class TutorialCommandCue {
  private step: TutorialStep | null = null;
  private target: HTMLElement | null = null;
  private revealed = new Set<string>();

  update(step: TutorialStep | null, waiting: boolean): void {
    if (step !== this.step) {
      this.step = step;
      this.revealed.clear();
    }
    const hq = headquarters(view.state, 0);
    const hqSelected =
      hq && view.selected.length === 1 && view.selected[0] === hq.id;
    let id: string | undefined;
    if (waiting && hqSelected) {
      if (step === "train") {
        const group = productionGroupOf(TUTORIAL_KINDS.unit);
        const toggle = document.getElementById(
          `production-group-toggle-${group}`,
        );
        id =
          toggle?.getAttribute("aria-expanded") === "false"
            ? toggle.id
            : `produce-${TUTORIAL_KINDS.unit}`;
      } else if (step === "build" && !placingBuilding()) {
        id = `build-${TUTORIAL_KINDS.building}`;
      } else if (step === "airstrike" && !targetingAirstrike()) {
        id = "airstrike";
      }
    }
    const candidate = id ? document.getElementById(id) : null;
    // Hidden controls have no layout; wait until the panel actually shows them.
    const next =
      candidate && candidate.getClientRects().length > 0 ? candidate : null;
    if (next !== this.target) {
      this.target?.classList.remove("tutorial-command-cue");
      this.target = next;
      next?.classList.add("tutorial-command-cue");
    }
    if (next && id && !this.revealed.has(id)) {
      const sidebar = next.closest<HTMLElement>(".sidebar");
      if (!sidebar) return;
      this.revealed.add(id);
      const panel = sidebar.getBoundingClientRect();
      const button = next.getBoundingClientRect();
      const padding =
        parseFloat(getComputedStyle(sidebar).scrollPaddingBottom) || 0;
      const visibleBottom = Math.max(panel.top, panel.bottom - padding);
      if (button.top < panel.top) sidebar.scrollTop += button.top - panel.top;
      else if (button.bottom > visibleBottom)
        sidebar.scrollTop += button.bottom - visibleBottom;
    }
  }
}
