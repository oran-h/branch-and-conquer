import { GARRISON } from "@bac/content";
import { garrisonOf, validateCommand } from "@bac/simulation";
import { issue, observed, setSelection, view } from "../game/session";
import { selectedGarrisonId } from "../input/garrison";
import { $ } from "./dom";
import { drawStrongpointPortrait } from "../art/strongpoint";

function controls(): HTMLElement {
  let panel = document.getElementById("garrison-panel");
  if (panel) return panel;
  panel = document.createElement("div");
  panel.id = "garrison-panel";
  panel.innerHTML = `<p id="garrison-risk" class="garrison-risk">Collapse kills everyone inside. Evacuate before shell health reaches zero.</p>
    <p id="garrison-status" role="status"></p>
    <div class="order-actions"><button id="garrison-enter">Garrison selected Sentinels</button><button id="garrison-exit">Evacuate Sentinels</button><button id="garrison-attack">Attack strongpoint</button></div>`;
  document.querySelector(".selection-panel")!.append(panel);
  $("garrison-enter").addEventListener("click", () => {
    const id = selectedGarrisonId();
    if (
      id !== null &&
      issue({
        type: "enter-garrison",
        entityIds: [...view.selected],
        garrisonId: id,
      })
    )
      setSelection([]);
  });
  $("garrison-exit").addEventListener("click", () => {
    const id = selectedGarrisonId();
    if (id !== null) issue({ type: "exit-garrison", garrisonId: id });
  });
  $("garrison-attack").addEventListener("click", () => {
    const id = selectedGarrisonId();
    if (id !== null)
      issue({
        type: "attack-garrison",
        entityIds: [...view.selected],
        garrisonId: id,
      });
  });
  return panel;
}

export function updateGarrisonPanel(): void {
  const panel = controls();
  const id = selectedGarrisonId();
  const building = id === null ? undefined : garrisonOf(observed(), id);
  panel.hidden = !building;
  if (!building) return;
  const own = building.owner === 0;
  const ruined = building.health <= 0;
  $("selection-title").textContent = ruined
    ? "Ruined strongpoint"
    : "Strongpoint";
  $("selection-count").textContent = own
    ? `${building.occupants.length}/${GARRISON.capacity}`
    : "—";
  $("selection-description").textContent = ruined
    ? "Ruined · no longer blocks movement"
    : own
      ? `${building.occupants.length}/${GARRISON.capacity} Sentinels · shell absorbs external hits`
      : building.owner === null
        ? `Neutral · holds ${GARRISON.capacity} Sentinels · select a squad, then this building`
        : "Enemy occupied · occupants concealed";
  $("health-label").textContent = "SHELL";
  $("health-value").textContent = `${building.health} / ${GARRISON.health}`;
  $("health-fill").style.width =
    `${(100 * building.health) / GARRISON.health}%`;
  for (const id of [
    "selection-shield",
    "shield-track",
    "selection-terrain",
    "selection-upgrade",
    "selection-ability",
    "selection-damage",
    "selection-classes",
  ])
    $(id).hidden = true;
  const ordinary = document.querySelector<HTMLElement>(
    ".selection-panel > .order-actions",
  );
  if (ordinary) ordinary.hidden = true;
  $("garrison-status").textContent = building.exitBlocked
    ? "Exit blocked · occupants remain inside"
    : own
      ? building.occupants
          .map(
            (unit, index) =>
              `Sentinel ${index + 1}: ${unit.health}/${unit.maxHealth}`,
          )
          .join(" · ")
      : "";
  const paused =
    view.paused ||
    !!view.replay ||
    !view.started ||
    view.state.outcome !== "playing";
  for (const type of ["enter", "exit", "attack"] as const) {
    const button = $<HTMLButtonElement>(`garrison-${type}`);
    button.hidden =
      ruined ||
      (type === "exit" ? !own : type === "attack" ? own : building.owner === 1);
    const command =
      type === "exit"
        ? { type: "exit-garrison" as const, garrisonId: building.id }
        : {
            type:
              type === "enter"
                ? ("enter-garrison" as const)
                : ("attack-garrison" as const),
            entityIds: [...view.selected],
            garrisonId: building.id,
          };
    const result = validateCommand(view.state, {
      ...command,
      playerId: 0,
      tick: view.state.tick,
    });
    button.disabled = paused || !result.ok;
    button.title = paused
      ? "Resume the match to issue orders."
      : result.ok
        ? type === "enter"
          ? "The shell protects these Sentinels, but collapse kills all occupants."
          : "Issue this order to the selected strongpoint."
        : result.reason;
    button.setAttribute("aria-description", button.title);
  }
  const canvas = $<HTMLCanvasElement>("portrait");
  canvas.hidden = false;
  $("portrait-placeholder").hidden = true;
  const team = document.querySelector<HTMLElement>(".portrait-team");
  if (team)
    team.textContent = own ? "BLUE" : building.owner === 1 ? "RED" : "NEUTRAL";
  canvas.dataset.portrait = "garrison";
  drawStrongpointPortrait(canvas, building.health);
}
