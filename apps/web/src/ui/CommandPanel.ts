import type Phaser from "phaser";
import { headquarters, isUnit } from "@bac/simulation";
import { view } from "../game/session";
import { MatchPanel } from "./MatchPanel";
import { SelectionPanel } from "./SelectionPanel";
import { ProductionPanel } from "./ProductionPanel";
import { ControlGroupPanel } from "./ControlGroupPanel";
import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { CameraControls } from "./camera-controls";
export class CommandPanel {
  private readonly match = new MatchPanel();
  private readonly selection: SelectionPanel;
  private readonly production = new ProductionPanel();
  private readonly controlGroups = new ControlGroupPanel();
  private readonly cameraControls: CameraControls;
  constructor(
    scene: Phaser.Scene,
    camera: () => BattlefieldCamera | undefined,
  ) {
    this.selection = new SelectionPanel(scene);
    this.cameraControls = new CameraControls(camera);
  }
  update(): void {
    const state = view.state,
      hq = headquarters(state, 0);
    const units = state.entities.filter((e) => e.owner === 0 && isUnit(e));
    this.match.update(state, units);
    this.selection.update(
      state.entities.filter((e) => view.selected.includes(e.id)),
    );
    this.production.update(state, hq);
    this.controlGroups.update();
    this.cameraControls.update();
  }
}
