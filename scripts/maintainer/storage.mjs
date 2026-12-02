import { execFileSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

function inside(root, path) {
  const rel = relative(root, path);
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(".." + sep) &&
    !isAbsolute(rel)
  );
}
function absolute(path) {
  return (
    typeof path === "string" &&
    isAbsolute(path) &&
    resolve(path) === path &&
    !/[,\r\n]/.test(path)
  );
}
function volumeSpec(value) {
  return (
    value &&
    absolute(value.mount) &&
    value.mount !== "/" &&
    /^[A-Fa-f0-9-]{36}$/.test(value.uuid)
  );
}
function macVolume(path) {
  try {
    const plist = execFileSync("/usr/sbin/diskutil", ["info", "-plist", path], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    return JSON.parse(
      execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], {
        input: plist,
        encoding: "utf8",
      }),
    );
  } catch {
    return null;
  }
}
function sameVolume(actual, expected) {
  return (
    actual?.MountPoint === expected.mount &&
    actual.VolumeUUID?.toUpperCase() === expected.uuid.toUpperCase()
  );
}

// This ignored, maintainer-owned configuration is never read from a PR snapshot.
// Keep the ledger/lock on the Mac; only heavy verification material moves.
export function workspaceStorage(
  state,
  {
    readVolume = macVolume,
    attach = (image, mount) =>
      execFileSync(
        "/usr/bin/hdiutil",
        ["attach", image, "-nobrowse", "-mountpoint", mount],
        { stdio: ["ignore", "pipe", "pipe"] },
      ),
  } = {},
) {
  const file = resolve(state, "storage.json");
  if (!existsSync(file)) return state;
  const config = JSON.parse(readFileSync(file, "utf8"));
  if (
    config.version !== 1 ||
    !absolute(config.root) ||
    !volumeSpec(config.volume) ||
    !volumeSpec(config.backing) ||
    !absolute(config.image) ||
    !inside(config.volume.mount, config.root) ||
    !inside(config.backing.mount, config.image)
  )
    throw new Error(
      "Invalid maintainer storage configuration; refusing fallback storage",
    );
  if (!sameVolume(readVolume(config.backing.mount), config.backing))
    throw new Error(
      "Maintainer SSD is unavailable or has the wrong volume UUID; reconnect the configured drive. No internal-disk fallback.",
    );
  if (!inside(config.backing.mount, realpathSync(config.image)))
    throw new Error("Maintainer disk image escaped the configured SSD");
  let mounted = readVolume(config.volume.mount);
  if (!sameVolume(mounted, config.volume)) {
    // Never cover an unexpected mounted volume/directory, or create /Volumes
    // placeholders on the internal disk when the real drive is disconnected.
    if (existsSync(config.volume.mount))
      throw new Error(
        "Unexpected maintainer workspace mount; refusing to replace it",
      );
    attach(config.image, config.volume.mount);
    mounted = readVolume(config.volume.mount);
  }
  if (!sameVolume(mounted, config.volume) || mounted.WritableVolume !== true)
    throw new Error(
      "Maintainer workspace volume is unavailable or read-only; refusing fallback storage",
    );
  let parent = config.root;
  while (!existsSync(parent)) parent = dirname(parent);
  if (
    realpathSync(parent) !== config.volume.mount &&
    !inside(config.volume.mount, realpathSync(parent))
  )
    throw new Error("Maintainer workspace escaped its mounted volume");
  mkdirSync(config.root, { recursive: true });
  accessSync(config.root, constants.W_OK);
  return realpathSync(config.root);
}

export function storagePath(state, name, options) {
  if (!["runs", "mirror.git", "npm-cache", "tools"].includes(name))
    throw new Error("Unknown maintainer storage directory");
  const root = workspaceStorage(state, options);
  const path = resolve(root, name);
  if (existsSync(path) && !inside(root, realpathSync(path)))
    throw new Error("Maintainer storage directory escaped its workspace");
  return path;
}
