import type { BattleEvent, EntityKind } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { sound } from "../audio";
import { PRESENTATION } from "../art/presentation";
import { WORLD_TO_SCREEN } from "../rendering/metrics";
import { burstSound } from "../rendering/burst-sound";
import type { AudioListener } from "./spatial";
import { spatialMix } from "./spatial";
import { observedShooter } from "./weapon-profiles";
import { playFiringSound } from "./weapon-player";
import {
  playDestructionSound,
  playImpactSound,
  playStormSound,
} from "./world-combat";

function eventMix(
  event: BattleEvent,
  listener: AudioListener | undefined,
  reach: "near" | "normal" | "far",
  at: "from" | "to",
) {
  const point = at === "from" ? event.from : event.to;
  return spatialMix(
    point.x * WORLD_TO_SCREEN,
    point.y * WORLD_TO_SCREEN,
    listener,
    reach,
  );
}

function destroyedKind(
  event: BattleEvent,
  known: ReadonlyMap<number, EntityKind>,
): EntityKind | undefined {
  return event.hit?.targetKind ?? known.get(event.entityId);
}

/** Sound only the already observed surface event; never recover a hidden source. */
export function playObservedEventSound(
  event: BattleEvent,
  known: ReadonlyMap<number, EntityKind>,
  listener?: AudioListener,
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
      playFiringSound(shooter, eventMix(event, listener, "normal", "from"));
      break;
    }
    case "freeze-launch":
    case "intercept":
    case "airstrike-intercepted":
      playFiringSound(
        observedShooter(event, known),
        eventMix(event, listener, "normal", "from"),
      );
      break;
    case "destroyed":
      playDestructionSound(
        destroyedKind(event, known),
        eventMix(event, listener, "far", "to"),
      );
      break;
    case "wreck-impact":
    case "strike-drone-impact":
      // Already a full boom — treat as vehicle destruction, not a second impact.
      playDestructionSound("tank", eventMix(event, listener, "far", "to"));
      break;
    case "splash-hit":
    case "drone-splash-hit":
    case "airstrike-impact":
    case "drone-impact":
      playImpactSound(false, eventMix(event, listener, "normal", "to"));
      break;
    case "base-blast":
      playDestructionSound(
        "headquarters",
        eventMix(event, listener, "far", "to"),
      );
      break;
    case "produced":
      sound("produced");
      break;
    case "storm-impact":
      playStormSound(eventMix(event, listener, "far", "to"));
      break;
    // A theft (#830) is told by the event feed; it has no cue of its own.
    case "credits-stolen":
      break;
  }
}
