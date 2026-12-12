// docker が ⌘K に出す探す対象: コンテナ（「Docker」の画面のサービス。画面の中の仲間・初めは ON。並びはブランチと DB のテーブルの間。行は ./paletteSource.tsx）
import type { PaletteViewSource } from "@/features/palette/ui";
import { useContainerSection } from "./paletteSource";

export const containerPaletteSource: PaletteViewSource = { id: "containers", label: "コンテナ", order: 125, byDefault: true, useSection: useContainerSection };
