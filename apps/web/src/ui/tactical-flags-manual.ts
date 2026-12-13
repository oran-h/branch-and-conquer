import { MAX_TACTICAL_MARKERS } from "../game/tactical-markers";

/**
 * The Field manual entry for personal tactical flags (#895), the Place
 * marker panel above the minimap (#471, #882). The limit comes from
 * `MAX_TACTICAL_MARKERS`, so changing it keeps the manual correct.
 */
export function tacticalFlagsManualEntry(): string {
  return `<dt>Place marker → tactical flags</dt><dd>Mark spots you want to remember, such as a crystal field to take or a route to hold. Press Place marker above the minimap, then click the battlefield; right click, Escape or the button again cancels. You can keep up to ${MAX_TACTICAL_MARKERS} flags at once. Each shows on the battlefield and the minimap and is listed under the button as Flag 1 to ${MAX_TACTICAL_MARKERS}: click its name to centre the camera on it (B goes back), or × to remove it. When you remove one, the others keep their numbers, and a new flag takes the lowest free number. Flags are only for you: the opponent never sees them and they reveal nothing. You place and remove them while the match runs, and a new match or a loaded save starts with none.</dd>`;
}
