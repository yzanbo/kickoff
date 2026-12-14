// native-packages.mjs の型（scripts/native-helpers.ts から読むため）

/** Swift のパッケージで作る補助コマンド（native/<name>/Package.swift の、name と同じ名前の実行ファイルの product を out/native/<name> に置く） */
export interface PackageHelper {
  name: string;
  /** 作れなかったときに使えなくなるもの（警告の文） */
  lost: string;
}

export type PackageBuildResult = "fresh" | "built" | "skipped" | "failed";

export interface PackageBuildOptions {
  root: string;
  outDir: string;
  cacheDir: string;
  run?: (command: string, args: string[]) => string;
  warn: (message: string) => void;
}

export const MIN_SWIFT: [number, number];
export function parseSwiftVersion(text: string): [number, number] | null;
export function swiftAtLeast(version: [number, number] | null, min?: [number, number]): boolean;
export function sourceFingerprint(dir: string, buildKey: string): string;
export function buildInPlace(
  helper: { name: string; lost: string },
  options: { output: string; cacheDir: string; fingerprint: string; warn: (message: string) => void },
  make: (temporary: string) => void,
): "fresh" | "built" | "failed";
export function buildPackageHelper(helper: PackageHelper, options: PackageBuildOptions & { run: (command: string, args: string[]) => string }): PackageBuildResult;
export function buildPackageHelpers(helpers: readonly PackageHelper[], options: PackageBuildOptions): PackageBuildResult[];
