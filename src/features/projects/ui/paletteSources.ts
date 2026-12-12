import type { PaletteNamedSource, PaletteViewSource } from "@/features/palette/ui";
import { useProjectItems } from "./paletteSource";
import { useSettingsItems } from "./settingsPaletteSource";
import { useTrashSection } from "./trashPaletteSource";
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

/**
 * ⌘K の設定（アプリの設定の節と項目・ツールバーのプロジェクトの設定の節と項目）。全体とプロジェクトに同じ名前の節があれば 2 行。
 * ほかのプロジェクトの設定は、最近開いたものにだけ出す
 */
export const settingsPaletteSource: PaletteNamedSource = {
  id: "settings",
  label: "設定",
  order: 70,
  byDefault: true,
  useItems: useSettingsItems,
};

/** ⌘K のゴミ箱の中身（ツールバーのプロジェクトのゴミ箱。画面の中の仲間・初めは OFF。並びは画面の中のものの最後） */
export const trashPaletteSource: PaletteViewSource = { id: "trash", label: "ゴミ箱", order: 200, byDefault: false, useSection: useTrashSection };
