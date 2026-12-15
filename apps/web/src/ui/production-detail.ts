import type { UnitKind } from "@bac/shared";
import { DEFINITIONS, isUnitKind } from "@bac/content";
import { $, escapeHtml } from "./dom";
import { phoneTouchPointer } from "./phone-mode-ui";
import { settings } from "../settings";

/**
 * The detail line under the production grid: the name and description of
 * the tile under the pointer or with keyboard focus, and why it cannot be
 * produced right now, if it cannot. With no tile pointed at or focused, it
 * lists the blocked units and why, so a reason never depends on hovering
 * (a disabled button cannot take keyboard focus).
 */

const IDLE = "Point or tab to a unit for details.";
/** The tile the pointer is over, and the tile with keyboard focus. */
let pointed: UnitKind | null = null;
let focused: UnitKind | null = null;
/** Which of the two the player used last; that one is shown. */
let lastInput: "pointer" | "focus" = "pointer";
/**
 * Where the pointer last was inside the grid, to tell a real move from a
 * synthetic one. Cleared when the pointer leaves, so coming back in, even to
 * the same spot, is a deliberate move.
 */
let pointerAt: { x: number; y: number } | null = null;
let drawn = "";
/** The latest reasons, one per tile the current producer shows. */
let latest: Readonly<Record<string, string>> = {};
/** For tiles blocked by their price: how far the player is from it (#604). */
let latestShortfalls: Readonly<Record<string, string>> = {};

function kindOf(target: Element | null): UnitKind | null {
  const id = target?.closest(".production-button, .repeat-button")?.id;
  const kind = id?.replace(/^(?:produce|repeat)-/, "");
  return kind && isUnitKind(kind) ? kind : null;
}

/**
 * The tile whose details are shown: whichever input the player used last,
 * so tabbing to a tile shows it even while the pointer rests on another
 * one, and moving the pointer again takes the line back.
 *
 * With `shown` (the current reasons, keyed by the tiles on screen), a
 * remembered tile the current producer does not show is ignored: switching
 * from a Port to the headquarters with a hotkey hides the Gunboat tile under
 * a resting pointer, and the line must not keep describing it (#403).
 */
export function chooseDetail(
  pointed: UnitKind | null,
  focused: UnitKind | null,
  lastInput: "pointer" | "focus",
  shown?: Readonly<Record<string, string>>,
): UnitKind | null {
  const visible = (kind: UnitKind | null) =>
    kind && (!shown || kind in shown) ? kind : null;
  const point = visible(pointed);
  const focus = visible(focused);
  if (lastInput === "focus" && focus) return focus;
  return point ?? focus;
}

export function detailedKind(): UnitKind | null {
  return chooseDetail(pointed, focused, lastInput, latest);
}

/**
 * Whether a pointer event is the player moving the mouse. Browsers also send
 * pointer moves at an unchanged position when content scrolls or reflows
 * under a resting cursor (for example when keyboard focus scrolls the
 * sidebar); those must not take the line back from keyboard focus.
 */
export function movedPointer(
  previous: { x: number; y: number } | null,
  x: number,
  y: number,
): boolean {
  return !previous || previous.x !== x || previous.y !== y;
}

/** The idle line: a prompt, then every blocked unit grouped by reason. */
export function idleMarkup(reasons: Readonly<Record<string, string>>): string {
  const byReason = new Map<string, string[]>();
  for (const [kind, reason] of Object.entries(reasons))
    if (reason && isUnitKind(kind))
      byReason.set(reason, [
        ...(byReason.get(reason) ?? []),
        DEFINITIONS[kind].name,
      ]);
  if (byReason.size === 0) return IDLE;
  const all = Object.keys(reasons).length;
  return (
    IDLE +
    [...byReason]
      .map(([reason, names]) =>
        names.length === all
          ? `<em>${escapeHtml(reason)}</em>`
          : `<em>${escapeHtml(names.join(", "))}: ${escapeHtml(reason)}</em>`,
      )
      .join("")
  );
}

/**
 * What the detail line says for `kind` with its current blocking `reason`,
 * and, when the price blocks it, the `shortfall` (missing credits and wait).
 */
export function detailMarkup(
  kind: UnitKind | null,
  reason: string,
  shortfall = "",
): string {
  if (!kind) return IDLE;
  const definition = DEFINITIONS[kind];
  const extra =
    reason && shortfall
      ? `<small class="credit-shortfall">${escapeHtml(shortfall)}</small>`
      : "";
  return `<strong>${escapeHtml(definition.name)}</strong> ${escapeHtml(definition.description)}${reason ? `<em>${escapeHtml(reason)}</em>` : ""}${extra}`;
}

/**
 * Redraws the line; called with each tile's current reason ("" when free)
 * and, for tiles blocked by their price, the shortfall text.
 */
export function updateProductionDetail(
  reasons: Readonly<Record<string, string>> = latest,
  shortfalls: Readonly<Record<string, string>> = latestShortfalls,
): void {
  latest = reasons;
  latestShortfalls = shortfalls;
  const kind = detailedKind();
  const markup = kind
    ? detailMarkup(kind, reasons[kind] ?? "", shortfalls[kind] ?? "")
    : idleMarkup(reasons);
  if (markup === drawn) return;
  drawn = markup;
  $("production-detail").innerHTML = markup;
}

export function bindProductionDetail(): void {
  const grid = $("production-grid");
  // A disabled button receives no pointer events of its own, so the grid
  // watches the pointer and asks which tile lies under it.
  grid.addEventListener("pointermove", (event) => {
    // Phone mode: a finger is not hovering, and iOS never reports it leaving,
    // so a tapped tile would stay described. A press shows it, below.
    if (phoneTouchPointer(event)) return;
    pointed = kindOf(document.elementFromPoint(event.clientX, event.clientY));
    if (movedPointer(pointerAt, event.clientX, event.clientY))
      lastInput = "pointer";
    pointerAt = { x: event.clientX, y: event.clientY };
    updateProductionDetail();
  });
  grid.addEventListener("pointerdown", (event) => {
    if (!phoneTouchPointer(event)) return;
    pointed = kindOf(document.elementFromPoint(event.clientX, event.clientY));
    lastInput = "pointer";
    updateProductionDetail();
  });
  const releaseTouch = (event: PointerEvent) => {
    if (!phoneTouchPointer(event)) return;
    pointed = null;
    pointerAt = null;
    updateProductionDetail();
  };
  grid.addEventListener("pointerup", releaseTouch);
  grid.addEventListener("pointercancel", releaseTouch);
  grid.addEventListener("pointerleave", () => {
    pointed = null;
    pointerAt = null;
    updateProductionDetail();
  });
  grid.addEventListener("focusin", (event) => {
    // Phone mode: a tap focuses the button on some browsers; only keyboard
    // focus describes a tile.
    if (
      settings().phoneMode &&
      !(event.target as Element).matches(":focus-visible")
    )
      return;
    focused = kindOf(event.target as Element);
    lastInput = "focus";
    updateProductionDetail();
  });
  grid.addEventListener("focusout", () => {
    focused = null;
    updateProductionDetail();
  });
  $("production-detail").textContent = IDLE;
  drawn = IDLE;
}
