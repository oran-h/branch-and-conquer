import { audible } from "../audio";
import { musicMode, updateMusic } from "../music";
import { stopFiringSounds } from "./weapon-player";

/** Presentation lifecycle for the constant recording and observed firing cues. */
export class MatchAudio {
  update(match: Parameters<typeof musicMode>[0]): void {
    const active =
      match.started &&
      !match.paused &&
      match.outcome === "playing" &&
      !document.hidden;
    if (!active || !audible("combat")) stopFiringSounds();
    updateMusic(musicMode(match));
  }
  suspend(): void {
    stopFiringSounds();
    updateMusic("paused");
  }
  reset(): void {
    stopFiringSounds();
    updateMusic("stopped");
  }
}
