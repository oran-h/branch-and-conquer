import { dogLegPose } from "../../rendering/robot-dog-gait";
import { polygon, type Context } from "../drawing";

/** A steel quadruped with pointed ears, a tool at its muzzle, and team panels. */
export function drawRobotDog(c: Context, accent: string, frame = 0): void {
  c.fillStyle = "#111b17a8";
  c.beginPath();
  c.ellipse(32, 41, 26, 11, 0, 0, Math.PI * 2);
  c.fill();

  // The far foreleg and near hindleg share a phase, as in a quadruped trot.
  const bob = frame === 0 ? 0 : -Math.abs(dogLegPose(frame, false).reach) / 5;
  for (const [hipX, hipY, front, far] of [
    [23, 29, false, true],
    [39, 29, true, true],
    [18, 36, false, false],
    [38, 36, true, false],
  ] as const) {
    const { reach, lift } = dogLegPose(frame, front === far);
    const kneeX = hipX + (front ? -3 : 4) + reach * 0.45;
    const kneeY = hipY + 6 + bob - lift * 0.55;
    const pawX = hipX + reach;
    const pawY = hipY + 14 - lift;
    polygon(
      c,
      [
        [hipX - 2, hipY + bob],
        [hipX + 3, hipY + bob],
        [kneeX + 2, kneeY],
        [pawX + 1, pawY - 2],
        [pawX + 4, pawY - 1],
        [pawX + 4, pawY + 1],
        [pawX - 2, pawY + 1],
        [kneeX - 2, kneeY + 1],
      ],
      far ? "#52645f" : "#778985",
    );
    c.fillStyle = far ? "#859790" : "#c3d1c8";
    c.fillRect(kneeX - 1.5, kneeY - 1, 3, 2.5);
  }
  c.save();
  c.translate(0, bob);
  polygon(
    c,
    [
      [17, 31],
      [11, 26],
      [6, 27],
      [12, 32],
      [16, 35],
    ],
    "#84958d",
  );
  polygon(
    c,
    [
      [14, 32],
      [21, 24],
      [39, 24],
      [47, 33],
      [42, 40],
      [22, 41],
      [15, 37],
    ],
    "#6e8380",
  );
  polygon(
    c,
    [
      [21, 25],
      [39, 25],
      [44, 31],
      [22, 33],
      [17, 30],
    ],
    "#c1cfc8",
  );
  polygon(
    c,
    [
      [18, 34],
      [35, 33],
      [40, 36],
      [34, 39],
      [21, 38],
    ],
    accent,
  );

  // The raised head and paired ears distinguish it from a wheeled vehicle.
  polygon(
    c,
    [
      [41, 27],
      [39, 15],
      [46, 22],
      [49, 21],
      [52, 14],
      [54, 25],
      [60, 29],
      [59, 35],
      [50, 37],
      [44, 32],
    ],
    "#a9b9b3",
  );
  polygon(
    c,
    [
      [50, 32],
      [61, 30],
      [62, 34],
      [57, 37],
      [51, 36],
    ],
    "#4a5c5f",
  );
  c.fillStyle = "#23525b";
  c.fillRect(48, 27, 8, 3);
  c.fillStyle = "#d4f5bc";
  c.fillRect(52, 27, 4, 2);
  c.restore();
}
