import type { PaletteNamedSource } from "@/features/palette/ui";
import { useProjectItems } from "./paletteSource";
import { useViewItems } from "./viewPaletteSource";

/** ⌘K のプロジェクト（押すとボード）。「〇〇 で新しいチャット」はプロジェクトの操作なので、何か入力したときだけ先に並べる */
export const projectPaletteSource: PaletteNamedSource = {
  id: "project",
  label: "プロジェクト",
  order: 10,
  byDefault: true,
  useItems: useProjectItems,
};

/**
 * ⌘K の画面（ツールバーのプロジェクトの画面。何も打たないときは最近開いたものの下に「このプロジェクトの画面」として、ツールバーと同じ並びで全部）。
 * ほかのプロジェクトの画面と「全〇〇」の画面は、最近開いたものにだけ出す
 */
export const viewPaletteSource: PaletteNamedSource = {
  id: "view",
  label: "画面",
  order: 40,
  byDefault: true,
  idleHeading: "このプロジェクトの画面",
  useItems: useViewItems,
};
