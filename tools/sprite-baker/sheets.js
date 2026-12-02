// What the baker renders: one entry per sprite sheet. Imported by the page
// that renders (bake.js) and by the runner that writes files (run.mjs).

/** Ring colors match the game's TEAM_COLORS; `paint` is a deeper shade. */
export const TEAMS = [
  { ring: "#73c8f5", paint: "#2f8fdc" },
  { ring: "#f57d68", paint: "#dc4a34" },
];

/** SHA-256 of each source model in models/. */
export const MODELS = {
  "attack-helicopter":
    "92c02ea81d6f03642b1a7eb576702ec876dc393ee7609a548ec98fadd313b3d5",
  "rock-moss-set":
    "451599a92e375059fda4c11fc9265e35dde547df6dbc65a6f0572b4d72ae9e88",
  gunboat: "92ee7aeb9ed087e984aa0bf0f2b82aa25f8510c2c4d4c3adb495452812784e9f",
  port: "5e78819dc01fa572bd5ee979373f7de4ccb16758abf6687bfc40b0b0a0f0cef5",
  "anti-tank-drone":
    "e96fe8a4e62d7762744023ee3e50e482ede43706e0bb7163ef2d730be5db7c89",
  soldier: "d1395255f7cfa8f766369e37e724fa44e2895a46a719d17f720c9c78b014a901",
  harvester: "45851ac7cb29e01f68b6d70b1bb14767ba6ea0920c2eae6b4a19fcea57d1f805",
  // Not drawn since #316 (the headquarters is built in compound.js); kept
  // with its attribution in models/README.md.
  headquarters:
    "d1bb55a3c13c1d10d67449e5562d8dcadffcf48cd661961f3850b6910fb6ddc7",
  "crystal-big":
    "f59b61527ad1596811cfc5082ba74c2af15aca1f30eb6e6cd5b35a3a09d9d49d",
  "crystal-small":
    "5ba846a8688282c80563c196ffd32f8e4c82f8c0635b1ca708ec065798fa08c0",
  "rock-1": "2d2f7f1a682e3d139f62f1587a21b2b85804beab2e4b3944fa91472c69ca95b6",
  "rock-2": "58c49713fbcc54c659b332f2570d54ee05ee0c08da62791f7f2fb6aedd2011de",
  "rock-3": "c9504983124efc901f5009d52244299bfd30e9f696cf85abcb3729598fd0a325",
  "rock-large-1":
    "a67266c78c6a1c76c2355a00642ed2d4bf829ecda2972cdf708c744de79e50fc",
  tank: "54362a8834bf2920a1de44fc9cdbd258730c6498bbe223f3a0d49001b1474a4f",
  "sniper-tower":
    "243c02ee88b725de132531aee7dfb9f57b4c1bd3335e59da085c5be3719dc244",
  turret: "1f734f4ea8a07899a32fc8afa91a888902c1a3fe8c4120bfeeefe2eaac8e79db",
  shield: "0421c6a6bcca2cdd5a18f72f6436e5679a423744979c6019b60bb3139347180f",
};

/** Models published as binary glTF; they keep the .glb of the original. */
const BINARY_MODELS = [
  "tank",
  "rock-moss-set",
  "anti-tank-drone",
  "attack-helicopter",
  "gunboat",
  "port",
  "sniper-tower",
  "turret",
  "shield",
];

/** File name of a model in models/. */
export const modelFile = (name) =>
  `${name}.${BINARY_MODELS.includes(name) ? "glb" : "gltf"}`;

/** Sixteen frames of one model, frame i facing the screen angle i × 22.5°. */
const directions = (frame) =>
  Array.from({ length: 16 }, (_, i) => ({
    ...frame,
    facing: (i * Math.PI * 2) / 16,
  }));

const SOLDIER_WEAPONS = [
  "GrenadeLauncher",
  "Knife_1",
  "Knife_2",
  "Pistol",
  "Revolver",
  "Revolver_Small",
  "RocketLauncher",
  "ShortCannon",
  "Shotgun",
  "Shovel",
  "SMG",
  "Sniper",
  "Sniper_2",
];

/**
 * Sheet fields:
 * - `frame`: frame size in pixels; `half`: half of the visible height in
 *   scene units; `lookAt`: height the camera aims at.
 * - `columns`: number of frames per row (defaults to all frames in one row).
 * - `teams`: one file per team (`name-0.png`, `name-1.png`) instead of one.
 * - `paint`: material (or list of materials) painted in the team color;
 *   `tint`: how strongly every other material is tinted toward it (0..1);
 *   `colors`: fixed colors for named materials, the same for both teams.
 * - `ring`, `shadow`: radii in pixels of the team ring and the ground shadow.
 * Frame fields:
 * - `model`: file in models/ without the extension (see modelFile); or
 *   `build`: a model built in code (BUILDS in bake.js) instead.
 * - `fit`: "height" scales the model to `size` units tall and keeps its own
 *   origin; "footprint" scales its longest side to `size` and centers it.
 * - `facing`: screen angle the model's front points at; `forward`: extra yaw
 *   if the model's front is not +Z; `yaw`: a fixed yaw instead of `facing`.
 * - `pose`: animation clip and moment (0..1); `hide`: node names not drawn.
 * - `replace`: one or more `{ node, with, offset }`: draws the prop `with`
 *   from props.js in place of the model's part `node` (hidden), on the same
 *   bone, shifted by `offset` ([x, y, z] in that node's units).
 * - `drill`: mounts the mining drill from drill.js on the model's front (+Z).
 * - `knitCap`: replaces the soldier's helmet with the knit cap from
 *   grenadier-kit.js; `grenadeBelt`: hangs its grenade belt across the chest;
 *   `twoHanded`: puts the left hand on the grenade launcher after the pose.
 * - `bulk`: widens a "height"-fitted figure across its shoulders and depth.
 * - `recolor`: "green", "depleted", "armored" or "stone", applied to the rendered
 *   pixels.
 */
export const SHEETS = {
  "anti-tank-drone": {
    frame: 64,
    half: 1.4,
    lookAt: 0.21,
    teams: true,
    paint: "Drone_Paint",
    // Two rotor phases, each with sixteen facings. The shadow is drawn on the ground.
    frames: [0, 0.125].flatMap((time) =>
      directions({
        model: "anti-tank-drone",
        fit: "footprint",
        size: 2.1,
        forward: -Math.PI / 2,
        pose: { clip: "RotorSpin", time },
      }),
    ),
  },
  soldier: {
    frame: 96,
    half: 0.72,
    lookAt: 0.5,
    teams: true,
    paint: "Character_Main",
    ring: 17,
    shadow: 19,
    columns: 16,
    frames: [
      { clip: "Idle_Shoot", time: 0 },
      ...Array.from({ length: 8 }, (_, phase) => ({
        clip: "Run_Gun",
        time: phase / 8,
      })),
    ].flatMap((pose) =>
      directions({
        model: "soldier",
        fit: "height",
        size: 1,
        pose,
        hide: SOLDIER_WEAPONS,
      }),
    ),
  },
  // The Sentinel's model as a field medic: white helmet and vest, team-colored
  // trousers, and a pistol instead of the rifle.
  medic: {
    frame: 96,
    half: 0.72,
    lookAt: 0.5,
    teams: true,
    paint: "Pants",
    colors: { Character_Main: "#e9efec" },
    ring: 17,
    shadow: 19,
    frames: directions({
      model: "soldier",
      fit: "height",
      size: 1,
      pose: { clip: "Idle_Shoot", time: 0 },
      hide: ["AK", ...SOLDIER_WEAPONS.filter((name) => name !== "Pistol")],
    }),
  },
  // The Sentinel's model and pose with an RPG-7 resting on the right
  // shoulder instead of the rifle and a team-colored bandana instead of the
  // helmet (both built in props.js).
  "rpg-soldier": {
    frame: 96,
    half: 0.72,
    lookAt: 0.5,
    teams: true,
    paint: "Character_Main",
    ring: 17,
    shadow: 19,
    frames: directions({
      model: "soldier",
      fit: "height",
      size: 1,
      pose: { clip: "Idle_Shoot", time: 0 },
      hide: ["AK", ...SOLDIER_WEAPONS],
      replace: [
        { node: "RocketLauncher", with: "rpg7", offset: [-3.1, 1.9, 0.8] },
        { node: "Head", with: "bandana" },
      ],
    }),
  },
  // The Sentinel's model as a Grenadier (#192): a broader build with the team
  // color on the vest and on a knit cap's cuff, dark olive trousers, a belt of
  // grenade shells across the chest, and the model's own grenade launcher held
  // in both hands instead of the rifle (parts from grenadier-kit.js). A larger
  // frame at the Sentinel's pixel density keeps the launcher inside it in every
  // direction.
  grenadier: {
    frame: 136,
    half: 1.02,
    lookAt: 0.5,
    teams: true,
    paint: "Character_Main",
    colors: { Pants: "#4a5233" },
    ring: 17,
    shadow: 19,
    frames: directions({
      model: "soldier",
      fit: "height",
      size: 1,
      pose: { clip: "Idle_Shoot", time: 0 },
      knitCap: true,
      grenadeBelt: true,
      twoHanded: true,
      bulk: 1.15,
      hide: [
        "AK",
        ...SOLDIER_WEAPONS.filter((name) => name !== "GrenadeLauncher"),
      ],
    }),
  },
  harvester: {
    frame: 80,
    half: 0.72,
    lookAt: 0.3,
    teams: true,
    tint: 0.7,
    ring: 20,
    shadow: 22,
    frames: directions({ model: "harvester", fit: "footprint", size: 0.95 }),
  },
  // The strike drone (#159), built in code (procedural.js). No ring or
  // shadow: the game draws its shadow on the ground below its flight height.
  drone: {
    frame: 64,
    half: 0.62,
    lookAt: 0.15,
    teams: true,
    paint: "Drone_Paint",
    ring: 0,
    shadow: 0,
    frames: directions({ procedural: "drone", fit: "footprint", size: 1 }),
  },
  // The recon quadcopter (#370), built in code (procedural.js). Like the
  // strike drone, no ring or shadow: the game draws its shadow below it.
  recon: {
    frame: 72,
    half: 0.62,
    lookAt: 0.15,
    teams: true,
    paint: "Recon_Paint",
    ring: 0,
    shadow: 0,
    frames: directions({ procedural: "recon", fit: "footprint", size: 1 }),
  },
  // The UAV (#589), built in code: a fixed-wing drone with a team-painted
  // fuselage. Like the other flyers it has no ring or baked shadow; the game
  // draws its shadow on the ground far below.
  uav: {
    frame: 96,
    half: 0.66,
    lookAt: 0.12,
    teams: true,
    paint: "Uav_Paint",
    ring: 0,
    shadow: 0,
    frames: directions({ procedural: "uav", fit: "footprint", size: 1 }),
  },
  // The Troop Transport (#392), built in code: an open military jeep with a
  // team-painted hood. Like the Bulldozer it has a ring and a baked shadow.
  "troop-transport": {
    frame: 96,
    half: 0.7,
    lookAt: 0.14,
    teams: true,
    paint: "Jeep_Paint",
    ring: 22,
    shadow: 24,
    frames: directions({
      procedural: "troop-transport",
      fit: "footprint",
      size: 1,
    }),
  },
  // The Observation Tower (#351): a watchtower built in code, one view.
  "observation-tower": {
    frame: 160,
    half: 0.95,
    lookAt: 0.6,
    teams: true,
    paint: "Watch_Paint",
    ring: 0,
    shadow: 34,
    frames: [
      {
        procedural: "observation-tower",
        fit: "footprint",
        size: 0.75,
        yaw: 0.6,
      },
    ],
  },
  // The Crystal Extractor (#350): a drilling rig built in code, one view.
  "crystal-extractor": {
    frame: 128,
    half: 0.85,
    lookAt: 0.3,
    teams: true,
    paint: "Extractor_Paint",
    ring: 0,
    shadow: 30,
    frames: [
      { procedural: "crystal-extractor", fit: "footprint", size: 1, yaw: 0.6 },
    ],
  },
  // The Attack Dog (#423): a small animal, framed like the infantry.
  "attack-dog": {
    frame: 96,
    half: 0.5,
    lookAt: 0.2,
    teams: true,
    paint: "Dog_Paint",
    ring: 16,
    shadow: 18,
    frames: directions({
      procedural: "attack-dog",
      fit: "footprint",
      size: 0.75,
    }),
  },
  // The Engineer (#142): an unarmed figure, framed like the infantry.
  engineer: {
    frame: 96,
    half: 0.5,
    lookAt: 0.25,
    teams: true,
    paint: "Engineer_Paint",
    ring: 16,
    shadow: 16,
    frames: directions({
      procedural: "engineer",
      fit: "footprint",
      size: 0.55,
    }),
  },
  // The Harvester's model as the Harvester 3000 Pro Max (#251): larger, with
  // darker armor plating, a stronger team tint and a big drill on the front.
  "heavy-harvester": {
    frame: 96,
    half: 0.72,
    lookAt: 0.3,
    teams: true,
    tint: 0.8,
    colors: { DrillSteel: "#b4bac0", DrillDark: "#454b51" },
    ring: 24,
    shadow: 26,
    frames: directions({
      model: "harvester",
      fit: "footprint",
      size: 1.3,
      drill: true,
      recolor: "armored",
    }),
  },
  tank: {
    frame: 96,
    half: 0.72,
    lookAt: 0.3,
    teams: true,
    paint: ["Tank_Main", "Tank_Main2"],
    ring: 24,
    shadow: 26,
    frames: directions({ model: "tank", fit: "footprint", size: 1.05 }),
  },
  // The Attack Helicopter (#328): body only, nose towards the heading. Its
  // main and tail blades and ground shadow are drawn by the game, which lifts the body
  // to its flying height, so the sheet has no ring or shadow of its own.
  "attack-helicopter": {
    frame: 96,
    half: 0.72,
    lookAt: 0.3,
    teams: true,
    paint: "Heli_Paint",
    ring: 0,
    shadow: 0,
    frames: directions({
      model: "attack-helicopter",
      fit: "footprint",
      size: 1.25,
      // The game spins the tail blades; hidden, they still set the fit.
      hide: ["Tail_Rotor"],
    }),
  },
  // The Sentinel's model behind a wooden heater shield held on its left side.
  "shielded-sentinel": {
    frame: 96,
    half: 0.72,
    lookAt: 0.5,
    teams: true,
    paint: "Character_Main",
    ring: 17,
    shadow: 19,
    frames: directions({
      model: "soldier",
      fit: "height",
      size: 1,
      pose: { clip: "Idle_Shoot", time: 0 },
      hide: SOLDIER_WEAPONS,
      attach: [
        {
          model: "shield",
          size: 0.5,
          position: [0.18, 0.24, 0.24],
          rotation: [0, -0.35, 0],
        },
      ],
    }),
  },
  // A rotating gun on a round base; the gun follows the target.
  turret: {
    frame: 112,
    half: 0.72,
    lookAt: 0.3,
    teams: true,
    paint: "Orange",
    tint: 0.25,
    ring: 0,
    shadow: 30,
    frames: directions({ model: "turret", fit: "footprint", size: 1.1 }),
  },
  // A wooden guard tower with a team-colored roof.
  "sniper-tower": {
    frame: 160,
    half: 0.95,
    lookAt: 0.75,
    teams: true,
    paint: "Celing",
    ring: 0,
    shadow: 38,
    frames: [{ model: "sniper-tower", fit: "footprint", size: 0.75, yaw: 0.6 }],
  },
  // The Bulldozer (#412): a tracked dozer with a front blade, built in code.
  bulldozer: {
    frame: 96,
    half: 0.72,
    lookAt: 0.25,
    teams: true,
    paint: "Dozer_Paint",
    ring: 24,
    shadow: 26,
    frames: directions({ procedural: "bulldozer", fit: "footprint", size: 1 }),
  },
  headquarters: {
    frame: 368,
    half: 1.3,
    lookAt: 0.42,
    teams: true,
    paint: "TeamPaint",
    ring: 0,
    shadow: 0,
    // The fortified army compound from compound.js (#316). It is drawn larger
    // than the 3×3 footprint: the sandbag ring and outbuildings stand on the
    // army yard the game draws around it.
    frames: [
      { build: "army-headquarters", fit: "footprint", size: 1.45, yaw: 0 },
    ],
  },
  // A ship is drawn with its bow towards the heading; its foam ring stands in
  // for the contact shadow, so there is no ring or shadow of the baker's own.
  gunboat: {
    frame: 96,
    half: 0.78,
    lookAt: 0.25,
    teams: true,
    paint: "Hull_Paint",
    ring: 0,
    shadow: 0,
    frames: directions({ model: "gunboat", fit: "footprint", size: 1.2 }),
  },
  port: {
    frame: 256,
    half: 0.9,
    lookAt: 0.5,
    teams: true,
    paint: ["Roof_Paint"],
    ring: 0,
    shadow: 0,
    frames: [{ model: "port", fit: "footprint", size: 1.1, yaw: 0.6 }],
  },
  "moss-rocks": {
    frame: 256,
    half: 0.72,
    lookAt: 0.3,
    teams: false,
    ring: 0,
    shadow: 78,
    featherShadow: true,
    outline: false,
    frames: [0.55, 1.3, 0.35, 2.1, 0.65, 1.8].map((yaw, index) => ({
      model: "rock-moss-set",
      mesh: `rock_moss_set_01_rock0${index + 1}`,
      fit: "footprint",
      size: [0.86, 0.82, 0.92, 0.89, 0.77, 0.9][index],
      yaw,
    })),
  },
  // Dedicated 3/4 hero-angle portraits for all 17 units and buildings (128x128,
  // no battlefield rings or shadows). Order matches PORTRAIT_KINDS in apps/web.
  portraits: {
    frame: 128,
    half: 0.72,
    lookAt: 0.45,
    pitch: (24 * Math.PI) / 180,
    rimLight: true,
    teams: true,
    ring: 0,
    shadow: 0,
    frames: [
      {
        key: "p-hq",
        model: "headquarters",
        fit: "footprint",
        size: 1.05,
        yaw: 0.65,
        half: 0.88,
        lookAt: 0.56,
        paint: "Blue",
      },
      {
        key: "p-soldier",
        model: "soldier",
        fit: "height",
        size: 1,
        yaw: 0.42,
        half: 0.6,
        lookAt: 0.54,
        pose: { clip: "Idle_Shoot", time: 0 },
        hide: SOLDIER_WEAPONS,
        paint: "Character_Main",
      },
      {
        key: "p-artillery",
        procedural: "artillery",
        fit: "footprint",
        size: 1.15,
        yaw: 0.62,
        half: 0.72,
        lookAt: 0.42,
        paint: "Unit_Paint",
      },
      {
        key: "p-tank",
        model: "tank",
        fit: "footprint",
        size: 1.1,
        yaw: 0.62,
        half: 0.68,
        lookAt: 0.34,
        paint: ["Tank_Main", "Tank_Main2"],
      },
      {
        key: "p-drone",
        model: "anti-tank-drone",
        fit: "footprint",
        size: 1.15,
        yaw: 0.55,
        half: 0.72,
        lookAt: 0.24,
        pose: { clip: "RotorSpin", time: 0 },
        paint: "Drone_Paint",
      },
      {
        key: "p-shielded",
        model: "soldier",
        fit: "height",
        size: 1,
        yaw: 0.52,
        half: 0.62,
        lookAt: 0.56,
        pose: { clip: "Idle_Shoot", time: 0 },
        hide: SOLDIER_WEAPONS,
        shield: true,
        paint: "Character_Main",
        colors: { Pants: "#2b3640" },
      },
      {
        key: "p-aircraft",
        procedural: "aircraft",
        fit: "footprint",
        size: 1.18,
        yaw: 0.68,
        half: 0.68,
        lookAt: 0.24,
        pitch: (30 * Math.PI) / 180,
        paint: "Unit_Paint",
      },
      {
        key: "p-harvester",
        model: "harvester",
        fit: "footprint",
        size: 1.05,
        yaw: 0.62,
        half: 0.66,
        lookAt: 0.34,
        tint: 0.7,
      },
      {
        key: "p-heavy-harvester",
        model: "harvester",
        fit: "footprint",
        size: 1.25,
        yaw: 0.62,
        half: 0.76,
        lookAt: 0.36,
        drill: true,
        recolor: "armored",
        tint: 0.8,
        colors: { DrillSteel: "#b4bac0", DrillDark: "#454b51" },
      },
      {
        key: "p-turret",
        procedural: "turret",
        fit: "footprint",
        size: 1.0,
        yaw: 0.62,
        half: 0.66,
        lookAt: 0.38,
        paint: "Unit_Paint",
      },
      {
        key: "p-sniper-tower",
        procedural: "sniper-tower",
        fit: "height",
        size: 1.05,
        yaw: 0.58,
        half: 0.66,
        lookAt: 0.56,
        paint: "Unit_Paint",
      },
      {
        key: "p-medic",
        model: "soldier",
        fit: "height",
        size: 1,
        yaw: 0.42,
        half: 0.6,
        lookAt: 0.54,
        pose: { clip: "Idle_Shoot", time: 0 },
        hide: ["AK", ...SOLDIER_WEAPONS.filter((name) => name !== "Pistol")],
        paint: "Pants",
        colors: { Character_Main: "#e9efec" },
      },
      {
        key: "p-bulldozer",
        procedural: "bulldozer",
        fit: "footprint",
        size: 1.12,
        yaw: 0.62,
        half: 0.68,
        lookAt: 0.38,
        paint: "Unit_Paint",
      },
      {
        key: "p-rpg",
        model: "soldier",
        fit: "height",
        size: 1,
        yaw: 0.45,
        half: 0.62,
        lookAt: 0.54,
        pose: { clip: "Idle_Shoot", time: 0 },
        hide: ["AK", ...SOLDIER_WEAPONS],
        replace: [
          { node: "RocketLauncher", with: "rpg7", offset: [-3.1, 1.9, 0.8] },
          { node: "Head", with: "bandana" },
        ],
        paint: "Character_Main",
      },
      {
        key: "p-grenadier",
        model: "soldier",
        fit: "height",
        size: 1,
        yaw: -0.32,
        half: 0.6,
        lookAt: 0.55,
        pose: { clip: "Idle_Shoot", time: 0 },
        hide: [
          "AK",
          ...SOLDIER_WEAPONS.filter((name) => name !== "GrenadeLauncher"),
        ],
        bandolier: true,
        paint: "Pants",
        colors: { Character_Main: "#5e703b" },
      },
      {
        key: "p-port",
        model: "port",
        fit: "footprint",
        size: 1.08,
        yaw: 0.62,
        half: 0.78,
        lookAt: 0.44,
        paint: ["Roof_Paint"],
      },
      {
        key: "p-gunboat",
        model: "gunboat",
        fit: "footprint",
        size: 1.15,
        yaw: 0.68,
        half: 0.72,
        lookAt: 0.28,
        paint: "Hull_Paint",
      },
    ],
  },
  terrain: {
    frame: 96,
    half: 0.72,
    lookAt: 0.3,
    teams: false,
    ring: 0,
    shadow: 0,
    frames: [
      ...["rock-1", "rock-2", "rock-3"].map((model) => ({
        model,
        fit: "footprint",
        size: 0.8,
        yaw: 0.6,
        recolor: "stone",
      })),
      {
        model: "rock-large-1",
        fit: "footprint",
        size: 0.95,
        yaw: 0.6,
        recolor: "stone",
      },
      {
        model: "crystal-big",
        fit: "footprint",
        size: 0.75,
        yaw: 0.6,
        recolor: "green",
      },
      {
        model: "crystal-big",
        fit: "footprint",
        size: 0.75,
        yaw: 2.4,
        recolor: "green",
      },
      {
        model: "crystal-small",
        fit: "footprint",
        size: 0.45,
        yaw: 0.6,
        recolor: "green",
      },
      {
        model: "crystal-small",
        fit: "footprint",
        size: 0.45,
        yaw: 2.4,
        recolor: "green",
      },
      // The same four crystals again, as they look once a deposit is empty.
      {
        model: "crystal-big",
        fit: "footprint",
        size: 0.75,
        yaw: 0.6,
        recolor: "depleted",
      },
      {
        model: "crystal-big",
        fit: "footprint",
        size: 0.75,
        yaw: 2.4,
        recolor: "depleted",
      },
      {
        model: "crystal-small",
        fit: "footprint",
        size: 0.45,
        yaw: 0.6,
        recolor: "depleted",
      },
      {
        model: "crystal-small",
        fit: "footprint",
        size: 0.45,
        yaw: 2.4,
        recolor: "depleted",
      },
    ],
  },
};
