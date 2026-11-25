import type Phaser from "phaser";
import type { PlayerId } from "@bac/shared";
import { TEAM_COLORS } from "./entity-textures";

/**
 * Draws an embedded weathered military concrete foundation pad beneath each
 * Headquarters: an organic feathered gravel/dirt collar blending into the
 * surrounding meadow, a textured concrete octagonal slab with expansion seams,
 * oil weathering, worn hazard bars, and directional ground contact AO.
 */
export function drawHeadquartersApron(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  team: PlayerId,
): void {
  const hash = (i: number) => {
    const v = Math.sin(i * 127.1 + team * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };

  // 1. Feathered organic gravel/packed-earth transition collar (embeds slab in terrain)
  const collarSize = 310;
  const collar = document.createElement("canvas");
  collar.width = collarSize;
  collar.height = collarSize;
  const cg = collar.getContext("2d")!;
  cg.translate(collarSize / 2, collarSize / 2);

  // Fill collar with real PBR dirt/mud texture tinted to warm compacted gravel
  cg.fillStyle = "#7a6d54";
  cg.fillRect(-collarSize / 2, -collarSize / 2, collarSize, collarSize);
  const collarKey = scene.textures.exists("pbr-dirt-mud")
    ? "pbr-dirt-mud"
    : "copper-spring-sand";
  if (scene.textures.exists(collarKey)) {
    const img = scene.textures
      .get(collarKey)
      .getSourceImage() as HTMLImageElement;
    const pat = cg.createPattern(img, "repeat");
    if (pat) {
      pat.setTransform(new DOMMatrix().scale(190 / img.width));
      cg.save();
      cg.globalCompositeOperation =
        collarKey === "pbr-dirt-mud" ? "source-over" : "soft-light";
      cg.globalAlpha = collarKey === "pbr-dirt-mud" ? 0.86 : 0.88;
      cg.fillStyle = pat;
      cg.fillRect(-collarSize / 2, -collarSize / 2, collarSize, collarSize);
      cg.restore();
    }
  }
  // Irregular blurred mask so gravel bleeds organically into the surrounding grass
  const mask = new Path2D();
  const pts = 64;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const rx = 132 + (hash(i * 3) - 0.5) * 18 + Math.sin(a * 5 + team) * 6;
    const ry = 114 + (hash(i * 3 + 1) - 0.5) * 16 + Math.cos(a * 4 + team) * 5;
    if (i === 0) mask.moveTo(Math.cos(a) * rx, Math.sin(a) * ry);
    else mask.lineTo(Math.cos(a) * rx, Math.sin(a) * ry);
  }
  mask.closePath();
  cg.globalCompositeOperation = "destination-in";
  cg.filter = "blur(11px)";
  cg.fillStyle = "#000";
  cg.fill(mask);
  cg.filter = "none";
  cg.globalCompositeOperation = "source-over";
  c.drawImage(collar, hx - collarSize / 2, hy - collarSize / 2);

  // 2. Textured weathered concrete foundation slab (chamfered octagon)
  const hw = 104;
  const hh = 88;
  const ch = 26;
  const oct = new Path2D();
  oct.moveTo(-hw + ch, -hh);
  oct.lineTo(hw - ch, -hh);
  oct.lineTo(hw, -hh + ch);
  oct.lineTo(hw, hh - ch);
  oct.lineTo(hw - ch, hh);
  oct.lineTo(-hw + ch, hh);
  oct.lineTo(-hw, hh - ch);
  oct.lineTo(-hw, -hh + ch);
  oct.closePath();

  c.save();
  c.translate(hx, hy);

  // Ground contact shadow + beveled concrete curb lip (SE drop)
  c.save();
  c.translate(4, 5);
  c.fillStyle = "rgba(18, 22, 16, 0.42)";
  c.fill(oct);
  c.restore();

  // Concrete base gradient (sunlit NW concrete to shaded SE concrete)
  const slabGrad = c.createLinearGradient(-hw, -hh, hw, hh);
  slabGrad.addColorStop(0, "#83857d");
  slabGrad.addColorStop(0.55, "#6b6e67");
  slabGrad.addColorStop(1, "#535751");
  c.fillStyle = slabGrad;
  c.fill(oct);

  c.save();
  c.clip(oct);

  // Overlay real PBR worn concrete aggregate texture
  const concreteKey = scene.textures.exists("pbr-concrete-worn")
    ? "pbr-concrete-worn"
    : "copper-spring-sand";
  if (scene.textures.exists(concreteKey)) {
    const img = scene.textures
      .get(concreteKey)
      .getSourceImage() as HTMLImageElement;
    const pat = c.createPattern(img, "repeat");
    if (pat) {
      pat.setTransform(new DOMMatrix().scale(160 / img.width));
      c.save();
      c.globalCompositeOperation =
        concreteKey === "pbr-concrete-worn" ? "source-over" : "overlay";
      c.globalAlpha = concreteKey === "pbr-concrete-worn" ? 0.62 : 0.42;
      c.fillStyle = pat;
      c.fillRect(-hw, -hh, hw * 2, hh * 2);
      c.restore();
    }
  }
  if (scene.textures.exists("meadow-detail")) {
    const img = scene.textures
      .get("meadow-detail")
      .getSourceImage() as HTMLImageElement;
    const pat = c.createPattern(img, "repeat");
    if (pat) {
      pat.setTransform(new DOMMatrix().scale(180 / img.width));
      c.save();
      c.globalCompositeOperation = "multiply";
      c.globalAlpha = 0.28;
      c.fillStyle = pat;
      c.fillRect(-hw, -hh, hw * 2, hh * 2);
      c.restore();
    }
  }

  // Concrete panel expansion seams (recessed dark line + subtle NW highlight)
  c.lineWidth = 1.4;
  for (const sx of [-62, -20, 22, 64]) {
    c.strokeStyle = "rgba(28, 31, 27, 0.42)";
    c.beginPath();
    c.moveTo(sx, -hh);
    c.lineTo(sx, hh);
    c.stroke();
    c.strokeStyle = "rgba(186, 188, 176, 0.14)";
    c.beginPath();
    c.moveTo(sx + 1.2, -hh);
    c.lineTo(sx + 1.2, hh);
    c.stroke();
  }
  for (const sy of [-46, 0, 46]) {
    c.strokeStyle = "rgba(28, 31, 27, 0.42)";
    c.beginPath();
    c.moveTo(-hw, sy);
    c.lineTo(hw, sy);
    c.stroke();
    c.strokeStyle = "rgba(186, 188, 176, 0.14)";
    c.beginPath();
    c.moveTo(-hw, sy + 1.2);
    c.lineTo(hw, sy + 1.2);
    c.stroke();
  }

  // Weathered oil stains, tracked mud & dust at vehicle exit/road junctions
  for (let i = 0; i < 14; i++) {
    const bx = (hash(i + 100) * 2 - 1) * (hw - 12);
    const by = (hash(i + 200) * 2 - 1) * (hh - 12);
    const r = 10 + hash(i + 300) * 22;
    const isDust = hash(i + 400) > 0.48;
    const g = c.createRadialGradient(bx, by, 1, bx, by, r);
    g.addColorStop(
      0,
      isDust ? "rgba(134, 118, 90, 0.34)" : "rgba(32, 34, 29, 0.28)",
    );
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(bx - r, by - r, r * 2, r * 2);
  }

  // Worn tactical hazard markings along the front launch bay edge
  const exitSide = team === 0 ? 1 : -1;
  const bayX = exitSide * (hw - 14);
  c.fillStyle = "rgba(198, 162, 66, 0.42)";
  for (let sy = -34; sy <= 26; sy += 12) {
    c.fillRect(bayX - 4, sy, 8, 6);
  }

  // Subtle team-colored bay guidance strip on the concrete apron (like the reference)
  c.fillStyle = TEAM_COLORS[team];
  c.globalAlpha = 0.65;
  c.fillRect(-30, hh - 9, 60, 3.5);
  c.globalAlpha = 0.22;
  c.fillRect(-34, hh - 11, 68, 7.5);
  c.globalAlpha = 1;

  // Inner directional contact AO directly beneath the HQ compound footprint
  const ao = c.createRadialGradient(4, 6, 18, 4, 6, 86);
  ao.addColorStop(0, "rgba(12, 16, 12, 0.46)");
  ao.addColorStop(0.65, "rgba(12, 16, 12, 0.2)");
  ao.addColorStop(1, "rgba(12, 16, 12, 0)");
  c.fillStyle = ao;
  c.fillRect(-hw, -hh, hw * 2, hh * 2);

  c.restore();

  // Crisp weathered concrete bevel rim (sunlit NW edge, dark SE edge)
  c.lineWidth = 2;
  c.strokeStyle = "rgba(42, 45, 39, 0.72)";
  c.stroke(oct);

  // Subtle dirt/grass tufts encroaching on the concrete perimeter corners
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + hash(i + 500) * 0.25;
    const gx = Math.cos(a) * (hw - 4 + hash(i + 600) * 10);
    const gy = Math.sin(a) * (hh - 4 + hash(i + 700) * 10);
    c.fillStyle =
      hash(i + 800) < 0.5
        ? "rgba(74, 88, 44, 0.62)"
        : "rgba(126, 112, 84, 0.48)";
    c.beginPath();
    c.ellipse(
      gx,
      gy,
      4 + hash(i + 900) * 5,
      2.5 + hash(i + 950) * 3,
      a,
      0,
      Math.PI * 2,
    );
    c.fill();
  }

  c.restore();
}
