import { renderSheet } from "./render-sheet.js";
import { buildStrongpoint } from "./strongpoint.js";

window.__STRONGPOINT_RESULT__ = await renderSheet({
  frameSize: 384,
  frustum: 2.35,
  lookY: 0.45,
  items: [0, 1, 2].map(buildStrongpoint),
});
