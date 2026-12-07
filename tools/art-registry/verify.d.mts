/** Typed boundary for the plain ESM art:verify gate (#902). */

import type { ArtEntityContract } from "./contract.mjs";

export interface PngDimensions {
  width: number;
  height: number;
}

export interface BattlefieldSheetMeta {
  frame: number;
  directional: boolean;
  columns?: number;
  rows?: number;
}

export interface FrameLayout {
  columns: number;
  rows: number;
}

export interface ArtInventory {
  readonly entityKinds: readonly string[];
  readonly registeredSheets: ReadonlySet<string>;
  readonly battlefieldSheets: ReadonlyMap<string, BattlefieldSheetMeta>;
  readonly portraitKinds: readonly string[];
  readonly portraitFrame: number;
  readonly portraitAtlases: ReadonlyMap<0 | 1, PngDimensions | null>;
  readonly pbrOwnedSheets: ReadonlySet<string>;
  readonly legacySelectedSheets: ReadonlySet<string>;
  teamPng: (sheetKey: string, team: 0 | 1) => PngDimensions | null;
}

export interface ArtFinding {
  code: string;
  message: string;
  kind?: string;
}

export declare const BATTLEFIELD_DIRECTIONS: 16;

export declare const CONSUMER_FRAME_LAYOUTS: Readonly<{
  soldier: FrameLayout;
  "anti-tank-drone": FrameLayout;
  "repair-depot": FrameLayout;
}>;

export declare function readPngDimensions(
  filePath: string,
): PngDimensions | null;

export declare function defaultTeamPng(
  sheetKey: string,
  team: 0 | 1,
): PngDimensions | null;

export declare function defaultHasTeamPng(sheetKey: string): boolean;

export declare function defaultPortraitAtlas(team: 0 | 1): PngDimensions | null;

export declare function isValidException(exception: unknown): boolean;

export declare function contractEntryProblems(entry: unknown): string[];

export declare function requiredFrameLayout(
  kind: string,
  meta: BattlefieldSheetMeta,
  options?: { waiveConsumerLayout?: boolean },
): FrameLayout;

export declare function battlefieldGeometryOk(
  dims: PngDimensions,
  meta: BattlefieldSheetMeta,
  kind?: string,
  options?: { waiveConsumerLayout?: boolean },
): boolean;

export declare function heroCellOk(
  atlas: PngDimensions | null,
  index: number,
  frame: number,
): boolean;

export declare function verifyArtContract(
  inventory: ArtInventory,
  contract?: Readonly<Record<string, ArtEntityContract>>,
): ArtFinding[];

export declare function formatFindings(findings: readonly ArtFinding[]): string;
