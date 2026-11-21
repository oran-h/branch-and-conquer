import { polygon, type Context } from "../drawing";

/**
 * Side view of a river gunboat facing right: a low hull, a cabin with a
 * team-coloured mast flag and a forward cannon. Like the Artillery it is kept
 * upright and mirrored to face west (`sideView` in the presentation table).
 */
export function drawGunboat(c: Context, accent: string): void {
  // Water around the hull, and the wake behind it.
  c.fillStyle = "#0c2a3a66";
  c.beginPath();
  c.ellipse(48, 70, 44, 11, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#cfe6ee55";
  c.beginPath();
  c.ellipse(20, 69, 14, 3, 0, 0, Math.PI * 2);
  c.fill();
  // Hull: flat stern, pointed bow, lit deck edge and a team stripe.
  polygon(
    c,
    [
      [10, 52],
      [84, 52],
      [93, 59],
      [80, 68],
      [18, 68],
      [10, 60],
    ],
    "#33444c",
  );
  polygon(
    c,
    [
      [12, 52],
      [82, 52],
      [87, 56],
      [14, 56],
    ],
    "#5f7680",
  );
  c.fillStyle = accent;
  c.fillRect(18, 61, 58, 3);
  // Cabin with a window strip, and the mast with a flag.
  polygon(
    c,
    [
      [28, 52],
      [33, 38],
      [58, 38],
      [63, 52],
    ],
    "#70838c",
  );
  c.fillStyle = "#17262d";
  c.fillRect(36, 42, 20, 5);
  c.strokeStyle = "#26363c";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(46, 38);
  c.lineTo(46, 24);
  c.stroke();
  c.fillStyle = accent;
  c.fillRect(46, 24, 9, 5);
  // Forward gun turret with its barrel along the facing.
  c.fillStyle = "#4a5c64";
  c.beginPath();
  c.ellipse(72, 49, 10, 6, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#26363c";
  c.fillRect(76, 46, 18, 4);
}
