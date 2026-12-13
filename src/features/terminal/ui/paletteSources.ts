// terminal が ⌘K に出す探す対象（ui/contributes.ts が paletteSources に入れる）
import type { PaletteViewSource } from "@/features/palette/ui";
import { useTerminalSection } from "./paletteSource";

/** 画面の中のもの: 開いているターミナル（下のパネルのタブとターミナルの別ウィンドウ。初めから ON） */
export const terminalPaletteSource: PaletteViewSource = { id: "terminals", label: "ターミナル", order: 190, byDefault: true, useSection: useTerminalSection };
