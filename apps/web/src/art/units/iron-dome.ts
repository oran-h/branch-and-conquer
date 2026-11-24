import { polygon, type Context } from "../drawing";

/**
 * Where the radar dish sits on the mast and where the launcher's tubes end,
 * in this texture's pixels. The entity renderer draws the turning dish and
 * the launch flash there, so the two files must agree.
 */
export const IRON_DOME_DISH = { x: 98, y: 30 };
export const IRON_DOME_MUZZLE = { x: 76, y: 38 };
export const IRON_DOME_TEXTURE_SIZE = 128;

/**
 * An Iron Dome battery in the headquarters' angled, three-quarter style and
 * palette: a concrete pad, a launcher raised on a turntable with four
 * missile tubes, a control cabin and a tall radar mast. The dish on the mast
 * and the launch flash are drawn each frame by the entity renderer, so they
 * can turn and light up; this texture stays still like the other buildings.
 */
export function drawIronDome(c: Context, accent: string): void {
  // Ground shadow.
  c.fillStyle = "#06100e55";
  c.beginPath();
  c.ellipse(64, 100, 50, 18, 0, 0, Math.PI * 2);
  c.fill();
  // Octagonal concrete pad: dark rim, lit top face, shaded front faces.
  polygon(
    c,
    [
      [16, 84],
      [34, 72],
      [94, 72],
      [112, 84],
      [112, 100],
      [94, 112],
      [34, 112],
      [16, 100],
    ],
    "#253631",
  );
  polygon(
    c,
    [
      [19, 84],
      [35, 75],
      [93, 75],
      [109, 84],
      [93, 94],
      [35, 94],
    ],
    "#8a9985",
  );
  polygon(
    c,
    [
      [19, 84],
      [35, 94],
      [35, 109],
      [19, 99],
    ],
    "#3e5146",
  );
  polygon(
    c,
    [
      [35, 94],
      [93, 94],
      [109, 84],
      [109, 99],
      [93, 109],
      [35, 109],
    ],
    "#526655",
  );
  // Team stripe along the front face and hazard ticks on the lit pad.
  c.fillStyle = accent;
  c.fillRect(40, 100, 48, 3);
  c.fillStyle = "#c9a93a";
  for (let i = 0; i < 5; i++) c.fillRect(42 + i * 9, 86, 5, 2);

  // Control cabin: a low box behind the launcher with a lit window.
  polygon(
    c,
    [
      [78, 70],
      [92, 62],
      [108, 66],
      [108, 80],
      [94, 86],
      [78, 80],
    ],
    "#3e5146",
  );
  polygon(
    c,
    [
      [78, 70],
      [92, 62],
      [108, 66],
      [94, 74],
    ],
    "#6f8479",
  );
  polygon(
    c,
    [
      [94, 74],
      [108, 66],
      [108, 80],
      [94, 86],
    ],
    "#526655",
  );
  c.fillStyle = "#28505a";
  c.fillRect(97, 76, 9, 4);
  c.fillStyle = "#9be2ff";
  c.fillRect(98, 77, 3, 2);

  // Radar mast rising from the cabin roof, braced by two struts.
  c.lineCap = "round";
  c.strokeStyle = "#17282a";
  c.lineWidth = 6;
  c.beginPath();
  c.moveTo(IRON_DOME_DISH.x, 66);
  c.lineTo(IRON_DOME_DISH.x, IRON_DOME_DISH.y + 6);
  c.stroke();
  c.strokeStyle = "#a8bbb0";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(IRON_DOME_DISH.x, 66);
  c.lineTo(IRON_DOME_DISH.x, IRON_DOME_DISH.y + 6);
  c.stroke();
  c.strokeStyle = "#17282a";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(IRON_DOME_DISH.x - 9, 66);
  c.lineTo(IRON_DOME_DISH.x, 44);
  c.moveTo(IRON_DOME_DISH.x + 9, 66);
  c.lineTo(IRON_DOME_DISH.x, 44);
  c.stroke();
  // Gimbal block under the dish.
  c.fillStyle = "#192d29";
  c.fillRect(IRON_DOME_DISH.x - 5, IRON_DOME_DISH.y + 3, 10, 6);

  // Turntable: a squat drum the launcher is mounted on.
  c.fillStyle = "#192d29";
  c.beginPath();
  c.ellipse(50, 86, 24, 11, 0, 0, Math.PI);
  c.lineTo(26, 76);
  c.ellipse(50, 76, 24, 11, 0, Math.PI, 0, false);
  c.closePath();
  c.fill();
  c.fillStyle = "#4a6259";
  c.beginPath();
  c.ellipse(50, 76, 24, 11, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#17282a";
  c.lineWidth = 2;
  c.stroke();
  c.fillStyle = accent;
  c.beginPath();
  c.ellipse(50, 77, 14, 6, 0, 0, Math.PI * 2);
  c.fill();

  // Hydraulic arm propping the launcher at its firing angle.
  c.strokeStyle = "#17282a";
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(60, 78);
  c.lineTo(54, 54);
  c.stroke();
  c.strokeStyle = "#c2d0c6";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(60, 78);
  c.lineTo(54, 54);
  c.stroke();

  // Launcher: a slab tilted up to the right, holding four missile tubes.
  c.save();
  c.translate(46, 72);
  c.rotate(-0.85);
  // Frame.
  c.fillStyle = "#192d29";
  c.fillRect(-8, -17, 52, 34);
  c.strokeStyle = "#17282a";
  c.lineWidth = 2;
  c.strokeRect(-8, -17, 52, 34);
  // Four tubes, each with a dark mouth and a team-coloured missile nose.
  for (let i = 0; i < 4; i++) {
    const y = -15 + i * 8;
    c.fillStyle = "#6e8279";
    c.fillRect(-6, y, 48, 7);
    c.fillStyle = "#a8bbb0";
    c.fillRect(-6, y, 48, 2);
    c.fillStyle = "#0e1b19";
    c.fillRect(38, y, 4, 7);
    c.fillStyle = accent;
    c.beginPath();
    c.moveTo(36, y + 1);
    c.lineTo(44, y + 3.5);
    c.lineTo(36, y + 6);
    c.closePath();
    c.fill();
  }
  // Band of panel lines across the tubes.
  c.strokeStyle = "#17282a";
  c.lineWidth = 1.5;
  for (const x of [8, 22]) {
    c.beginPath();
    c.moveTo(x, -16);
    c.lineTo(x, 16);
    c.stroke();
  }
  c.restore();
}
