import {
  isRestartFlashPending,
  restartBannerSuppressed as flashBannerSuppressed,
} from "./restart-flash";
import { isRestartLavaPending } from "./restart-lava";
import { isRestartNukePending } from "./restart-nuke";
import { isRestartTsunamiPending } from "./restart-tsunami";

/** Blocks re-arm or a second confirm while a restart cinematic runs. */
export function isRestartEffectPending(): boolean {
  return (
    isRestartFlashPending() ||
    isRestartNukePending() ||
    isRestartLavaPending() ||
    isRestartTsunamiPending()
  );
}

/** Extends #717 banner suppression while a restart cinematic runs. */
export function restartBannerSuppressed(): boolean {
  return (
    flashBannerSuppressed() ||
    isRestartNukePending() ||
    isRestartLavaPending() ||
    isRestartTsunamiPending()
  );
}
