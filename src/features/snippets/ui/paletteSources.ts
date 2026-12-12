import type { PaletteNamedSource } from "@/features/palette/ui";
import { useSnippetItems } from "./paletteSource";

/** ⌘K の「定型文」のピル（名前の仲間・初めは ON。いま見ているチャットのプロジェクトで使う定型文を、そのチャットの入力欄に入れる） */
export const snippetPaletteSource: PaletteNamedSource = {
  id: "snippets",
  label: "定型文",
  order: 80,
  byDefault: true,
  useItems: useSnippetItems,
};
