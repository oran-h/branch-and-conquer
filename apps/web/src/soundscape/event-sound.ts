import type { BattleEvent, EntityKind } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { sound } from "../audio";
import { PRESENTATION } from "../art/presentation";
import { burstSound } from "../rendering/burst-sound";
import { observedShooter } from "./weapon-profiles";
import { playFiringSound } from "./weapon-player";

/** Sound only the already observed surface event; never recover a hidden source. */
export function playObservedEventSound(
  event: BattleEvent,
  known: ReadonlyMap<number, EntityKind>,
): void {
  if (event.tunnelId !== undefined) return;
  switch (event.type) {
    case "shot": {
      const shooter = observedShooter(event, known);
      // Cadence follows only the observed kind, including a dead shooter's hit
      // record. Hidden sources never reveal a kind through their sound timing.
      if (
        shooter !== undefined &&
        !burstSound(
          event.tick,
          DEFINITIONS[shooter].weapon?.cooldown ?? 0,
          PRESENTATION[shooter].soundEvery,
        )
      )
        return;
      playFiringSound(shooter);
      break;
    }
    case "freeze-launch":
    case "intercept":
    case "airstrike-intercepted":
      playFiringSound(observedShooter(event, known));
      break;
    case "destroyed":
    case "wreck-impact":
    case "strike-drone-impact":
      sound("destroyed");
      break;
    case "produced":
      sound("produced");
      break;
    case "storm-impact":
      sound("storm");
      break;
    // A theft (#830) is told by the event feed; it has no cue of its own.
    case "credits-stolen":
      break;
  }
}
