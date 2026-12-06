// 設定の機能の取り決め（ルートは src/features/settings/core/routes/shortcuts.ts。値の読み書き GET / PUT /api/settings は取り決めの外の legacy のルート）。
// ショートカットの知らせはこの Mac の画面だけ（端末には開かない）
import { empty, type Contract } from "@shared/foundation/contract";
import type { ShortcutsReportBody } from "./shortcuts";

export const shortcutsContract = {
  /** いまのショートカットの一覧（画面のメインのウィンドウが、開いたとき・キーを変えたとき・コアにつなぎ直したときに知らせる。AI の list_shortcuts が読む） */
  "PUT /api/shortcuts": empty<ShortcutsReportBody>(),
} as const satisfies Contract;
