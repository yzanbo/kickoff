// browser が ⌘K に出す探す対象（ui/contributes.ts が paletteSources に入れる）
import type { PaletteViewSource } from "@/features/palette/ui";
import { useBrowserTabSection } from "./paletteSource";

/** 画面の中のもの: ブラウザのタブ（ツールパネルとブラウザの別ウィンドウのタブ。初めから ON） */
export const browserTabPaletteSource: PaletteViewSource = { id: "browserTabs", label: "ブラウザのタブ", order: 180, byDefault: true, useSection: useBrowserTabSection };
