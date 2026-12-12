// ⌘K の「操作」のピル（名前の仲間）。palette 自身が探す対象に登録する（行は ./commandSource.tsx）
import { useCommandItems } from "./commandSource";
import type { PaletteNamedSource } from "./sources";

export const commandPaletteSource: PaletteNamedSource = { id: "command", label: "操作", order: 50, byDefault: true, useItems: useCommandItems };
