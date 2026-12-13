// native-packages.mjs の型（scripts/native-helpers.ts から読むため）

/** Swift のパッケージで作る補助コマンド（native/<name>/Package.swift の実行ファイルの product を out/native/<name> に置く） */
export interface PackageHelper {
  name: string;
  product: string;
  /** swift build --traits に渡す trait（パッケージ自身の trait。依存の trait は Package.swift で選ぶ） */
  traits?: string[];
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
export function sourceFingerprint(dir: string, options?: { traits?: string[]; swift?: string }): string;
export function buildPackageHelper(helper: PackageHelper, options: PackageBuildOptions & { run: (command: string, args: string[]) => string }): PackageBuildResult;
export function buildPackageHelpers(helpers: readonly PackageHelper[], options: PackageBuildOptions): PackageBuildResult[];
