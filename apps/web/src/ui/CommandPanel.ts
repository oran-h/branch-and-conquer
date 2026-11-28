import type Phaser from "phaser";
import { isUnit } from "@bac/simulation";
import { activeProducer } from "../input/production";
import { view } from "../game/session";
import { MatchPanel } from "./MatchPanel";
import { SelectionPanel } from "./SelectionPanel";
import { ProductionPanel } from "./ProductionPanel";
import { ControlGroupPanel } from "./ControlGroupPanel";
import { updateTunnelPanel } from "./tunnel-panel";
import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { CameraControls } from "./camera-controls";
import { updateEventFeed } from "./event-feed-panel";
import { updateGarrisonPanel } from "./garrison-panel";
export class CommandPanel {
  private readonly match = new MatchPanel();
  private readonly selection: SelectionPanel;
  private readonly production: ProductionPanel;
  private readonly controlGroups: ControlGroupPanel;
  private readonly cameraControls: CameraControls;
  constructor(
    scene: Phaser.Scene,
    camera: () => BattlefieldCamera | undefined,
  ) {
    this.selection = new SelectionPanel(scene);
    this.production = new ProductionPanel(scene);
    this.controlGroups = new ControlGroupPanel(camera);
    this.cameraControls = new CameraControls(camera);
  }
  update(): void {
    const state = view.state,
      producer = activeProducer();
    const units = state.entities.filter((e) => e.owner === 0 && isUnit(e));
    this.match.update(state, units);
    this.selection.update(
      state.entities.filter((e) => view.selected.includes(e.id)),
    );
    this.production.update(state, producer);
    updateGarrisonPanel();
    this.controlGroups.update();
    updateTunnelPanel();
    this.cameraControls.update();
    updateEventFeed();
  }
}
