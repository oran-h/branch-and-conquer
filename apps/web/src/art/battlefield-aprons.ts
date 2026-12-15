import type Phaser from "phaser";
import type { PlayerId } from "@bac/shared";
import { TEAM_COLORS } from "./entity-textures";

export type ApronBiome = "verdant" | "copper" | "alpine" | "tidal";

interface ApronTheme {
  collarFill: string;
  collarTexture: string;
  slabTop: string;
  slabMid: string;
  slabBottom: string;
  shadowColor: string;
  dustTint: string;
  oilTint: string;
  tuftPrimary: string;
  tuftSecondary: string;
}

const APRON_THEMES: Record<ApronBiome, ApronTheme> = {
  verdant: {
    collarFill: "#7a6d54",
    collarTexture: "pbr-dirt-mud",
    slabTop: "#83857d",
    slabMid: "#6b6e67",
    slabBottom: "#535751",
    shadowColor: "rgba(18, 22, 16, 0.42)",
    dustTint: "rgba(134, 118, 90, 0.34)",
    oilTint: "rgba(32, 34, 29, 0.28)",
    tuftPrimary: "rgba(74, 88, 44, 0.62)",
    tuftSecondary: "rgba(126, 112, 84, 0.48)",
  },
  copper: {
    collarFill: "#b88254",
    collarTexture: "copper-spring-sand",
    slabTop: "#9a8a76",
    slabMid: "#7d6d5c",
    slabBottom: "#5d4e42",
    shadowColor: "rgba(54, 24, 18, 0.46)",
    dustTint: "rgba(214, 164, 112, 0.36)",
    oilTint: "rgba(56, 36, 26, 0.3)",
    tuftPrimary: "rgba(176, 128, 82, 0.56)",
    tuftSecondary: "rgba(138, 92, 58, 0.46)",
  },
  alpine: {
    collarFill: "#9eb4c4",
    collarTexture: "alpine-snow",
    slabTop: "#8f9ea8",
    slabMid: "#718390",
    slabBottom: "#536574",
    shadowColor: "rgba(20, 42, 66, 0.44)",
    dustTint: "rgba(230, 242, 250, 0.36)",
    oilTint: "rgba(30, 46, 60, 0.3)",
    tuftPrimary: "rgba(232, 242, 248, 0.72)",
    tuftSecondary: "rgba(154, 180, 198, 0.52)",
  },
  tidal: {
    collarFill: "#8f886e",
    collarTexture: "pbr-dirt-mud",
    slabTop: "#848c8a",
    slabMid: "#697374",
    slabBottom: "#4d595c",
    shadowColor: "rgba(14, 30, 38, 0.46)",
    dustTint: "rgba(176, 164, 132, 0.32)",
    oilTint: "rgba(24, 38, 44, 0.3)",
    tuftPrimary: "rgba(146, 140, 108, 0.56)",
    tuftSecondary: "rgba(86, 102, 76, 0.46)",
  },
};

/**
 * Draws an embedded weathered military concrete foundation pad beneath each
 * Headquarters: an organic feathered collar blending into the surrounding
 * biome, a textured concrete octagonal slab with expansion seams, weathering,
 * worn hazard bars, and directional NW->SE ground contact AO.
 */
export function drawHeadquartersApron(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  team: PlayerId,
  biome: ApronBiome = "verdant",
): void {
  const theme = APRON_THEMES[biome];
  const hash = (i: number) => {
    const v = Math.sin(i * 127.1 + team * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };

  // 1. Feathered organic transition collar (embeds slab in biome terrain)
  const collarSize = 310;
  const collar = document.createElement("canvas");
  collar.width = collarSize;
  collar.height = collarSize;
  const cg = collar.getContext("2d")!;
  cg.translate(collarSize / 2, collarSize / 2);

  cg.fillStyle = theme.collarFill;
  cg.fillRect(-collarSize / 2, -collarSize / 2, collarSize, collarSize);
  const collarKey = scene.textures.exists(theme.collarTexture)
    ? theme.collarTexture
    : scene.textures.exists("pbr-dirt-mud")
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
        collarKey === "pbr-dirt-mud" && biome === "verdant"
          ? "source-over"
          : "soft-light";
      cg.globalAlpha = 0.82;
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
  c.fillStyle = theme.shadowColor;
  c.fill(oct);
  c.restore();

  // Concrete base gradient (sunlit NW concrete to shaded SE concrete)
  const slabGrad = c.createLinearGradient(-hw, -hh, hw, hh);
  slabGrad.addColorStop(0, theme.slabTop);
  slabGrad.addColorStop(0.55, theme.slabMid);
  slabGrad.addColorStop(1, theme.slabBottom);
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
    g.addColorStop(0, isDust ? theme.dustTint : theme.oilTint);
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

  // Subtle biome tufts / snowdrifts / gravel encroaching on the concrete perimeter corners
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + hash(i + 500) * 0.25;
    const gx = Math.cos(a) * (hw - 4 + hash(i + 600) * 10);
    const gy = Math.sin(a) * (hh - 4 + hash(i + 700) * 10);
    c.fillStyle = hash(i + 800) < 0.5 ? theme.tuftPrimary : theme.tuftSecondary;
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
