import { tileCenter } from "../../packages/content/src";
import { createGame, spawnEntity } from "../../packages/simulation/src";

export const crossing = { x: 19, y: 13 };
export const destination = tileCenter(25, 13);
export const redirect = tileCenter(14, 17);

export function mixedGroupFixture(startsInPassage = false) {
  const state = createGame();
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.map.deposits = [];
  state.map.terrain.fill(0);
  for (let y = 0; y < state.map.height; y++)
    if (y !== crossing.y)
      state.map.terrain[y * state.map.width + crossing.x] = 1;
  state.explored[0].fill(1);
  state.players[1].credits = 0;

  const formation = [
    spawnEntity(
      state,
      "soldier",
      0,
      startsInPassage ? tileCenter(crossing.x, crossing.y) : tileCenter(15, 12),
    ),
    spawnEntity(state, "soldier", 0, tileCenter(15, 14)),
    spawnEntity(state, "tank", 0, tileCenter(14, 12)),
    spawnEntity(state, "tank", 0, tileCenter(14, 14)),
  ];

  return { state, ids: formation.map((unit) => unit.id) };
}
