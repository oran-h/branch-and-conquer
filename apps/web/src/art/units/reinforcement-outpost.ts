import { polygon, type Context } from "../drawing";

export function drawReinforcementOutpost(c: Context, accent: string): void {
  // Front wall and recessed side wall, with horizontal timber seams.
  c.fillStyle = "#987052";
  c.fillRect(21, 54, 61, 49);
  polygon(
    c,
    [
      [82, 54],
      [107, 47],
      [107, 93],
      [82, 103],
    ],
    "#654832",
  );
  c.fillStyle = "#6d4b34";
  for (let y = 62; y < 103; y += 8) c.fillRect(21, y, 61, 2);

  // Broad doorway on the front, with a short entry step.
  c.fillStyle = "#c19870";
  c.fillRect(38, 69, 29, 34);
  c.fillStyle = "#251e18";
  c.fillRect(42, 74, 21, 29);
  c.fillStyle = "#746650";
  c.fillRect(35, 103, 35, 5);

  // Pitched sheet-metal roof, with a bright ridge and standing seams.
  polygon(
    c,
    [
      [15, 57],
      [49, 27],
      [87, 57],
    ],
    "#748087",
  );
  polygon(
    c,
    [
      [49, 27],
      [76, 19],
      [113, 48],
      [87, 57],
    ],
    "#465760",
  );
  c.strokeStyle = "#9aabb2";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(49, 27);
  c.lineTo(76, 19);
  c.moveTo(63, 23);
  c.lineTo(100, 52);
  c.stroke();

  // Team flag over the entrance.
  c.fillStyle = "#d8cdc0";
  c.fillRect(50, 11, 3, 35);
  polygon(
    c,
    [
      [53, 11],
      [74, 15],
      [66, 22],
      [53, 24],
    ],
    accent,
  );
}
