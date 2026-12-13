import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { COMBAT_STIM_SHORTCUT } from "../input/action-shortcuts";
import {
  refreshStimButton,
  setStimButtonRect,
  stimOffer,
  stimSecondsLeft,
} from "../input/combat-stim";
import { view } from "../game/session";
import { STIM_AMBER as AMBER } from "./combat-stim";
import { WORLD_TO_SCREEN as scale } from "./metrics";

const HUD = 0x17221b;
const HUD_TEXT = "#e8efe0";

/**
 * The small button above the selected squad, or, when it is closed, one
 * badge with the seconds left on the boost that ends first.
 */
export class StimOverlay {
  private label?: Phaser.GameObjects.Text;

  constructor(private readonly scene: Phaser.Scene) {}

  render(state: Readonly<GameState>, g: Phaser.GameObjects.Graphics): void {
    const { open } = refreshStimButton(view.state);
    const squad = state.entities.filter(
      (e) => view.selected.includes(e.id) && e.owner === 0 && !e.tunnel,
    );
    const seconds = open ? null : stimSecondsLeft(state);
    if (!squad.length || (!open && seconds === null)) {
      setStimButtonRect(null);
      this.label?.setVisible(false);
      return;
    }
    let text: string;
    if (open) {
      const { count, price } = stimOffer(view.state);
      text = `Stim · ${count} · ◆${price} · ${COMBAT_STIM_SHORTCUT}`;
    } else text = `${seconds}s`;
    const label = (this.label ??= this.scene.add
      .text(0, 0, "", {
        fontFamily: '"Barlow", sans-serif',
        fontSize: "14px",
        fontStyle: "bold",
        color: HUD_TEXT,
      })
      .setOrigin(0, 0.5)
      .setDepth(10002));
    label.setText(text).setVisible(true);
    const xs = squad.map((e) => e.x * scale),
      ys = squad.map((e) => e.y * scale);
    const height = 26,
      width = 34 + label.width + 12;
    const x = (Math.min(...xs) + Math.max(...xs)) / 2 - width / 2,
      y = Math.min(...ys) - 64;
    g.fillStyle(HUD, 0.92);
    g.fillRoundedRect(x, y, width, height, height / 2);
    g.lineStyle(1.5, AMBER, 1);
    g.strokeRoundedRect(x, y, width, height, height / 2);
    // A lightning bolt.
    const bx = x + 12,
      by = y + 5;
    g.fillStyle(AMBER, 1);
    g.fillTriangle(bx + 7, by, bx, by + 9, bx + 6, by + 9);
    g.fillTriangle(bx + 5, by + 6, bx + 11, by + 6, bx + 3, by + 16);
    label.setPosition(x + 30, y + height / 2);
    setStimButtonRect(open ? { x, y, width, height } : null);
  }

  reset(): void {
    this.label?.destroy();
    this.label = undefined;
  }
}
