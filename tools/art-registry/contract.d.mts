/** Typed boundary for the plain ESM art contract (#902). */

export type BakePipeline =
  "render-studio" | "legacy-sprite-baker" | "canvas-pending";

export type Compliance = "required-pbr" | "legacy-pending" | "canvas-pending";

export interface ArtException {
  issue: number;
  reason: string;
  waiveConsumerLayout?: boolean;
}

export interface ArtEntityContract {
  bake: BakePipeline;
  sheetKey?: string;
  battlefieldRequired: boolean;
  heroRequired: boolean;
  compliance: Compliance;
  exception?: ArtException;
}

export declare const ART_CONTRACT: Readonly<Record<string, ArtEntityContract>>;

export declare const PBR_PROTECTED_SHEETS: readonly string[];

export declare function sheetKeyFor(
  kind: string,
  contract?: ArtEntityContract,
): string;
