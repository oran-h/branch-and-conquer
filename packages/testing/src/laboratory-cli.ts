// Runs one combat laboratory fight (#629) headless and prints its result.
//   pnpm lab tank,tank soldier,soldier,soldier,soldier
// Each argument is one side's squad (blue first): comma-separated unit kinds.
import { TICKS_PER_SECOND, type UnitKind } from "@bac/shared";
import { LABORATORY_KINDS, LABORATORY_SQUAD_LIMIT } from "@bac/content";
import { createLaboratory, hashState, laboratoryResult } from "@bac/simulation";
import { playLaboratory } from "@bac/computer-ai";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
if (args.length !== 2) {
  console.error(
    "Usage: pnpm lab <blue squad> <red squad>, e.g. pnpm lab tank,tank soldier,soldier,soldier\n" +
      `Up to ${LABORATORY_SQUAD_LIMIT} units per side, from: ${LABORATORY_KINDS.join(", ")}`,
  );
  process.exit(1);
}
const squads = args.map((arg) => arg.split(",") as UnitKind[]) as [
  UnitKind[],
  UnitKind[],
];
let state;
try {
  state = createLaboratory({ squads });
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
playLaboratory(state);
const result = laboratoryResult(state);
console.log(
  JSON.stringify(
    {
      squads,
      ...result,
      seconds: result.ticks / TICKS_PER_SECOND,
      hash: hashState(state),
      note: "One fixed arena and one attack policy: a single result does not establish overall balance. Mirror fights currently favor the side updated later in a tick (#343).",
    },
    null,
    2,
  ),
);
