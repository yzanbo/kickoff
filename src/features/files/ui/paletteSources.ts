import type { PaletteViewSource } from "@/features/palette/ui";
import { useFileSection } from "./paletteSource";

/** ⌘K の「ファイル」のピル（画面の中の仲間・初めは ON。ツールパネルが見ている作業場所のファイルを名前とパスで探す） */
export const filePaletteSource: PaletteViewSource = {
  id: "files",
  label: "ファイル",
  order: 100,
  byDefault: true,
  useSection: useFileSection,
};
