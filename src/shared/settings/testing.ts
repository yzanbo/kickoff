// 設定の機能のテストのデータ（テストからだけ使う）
import type { ShortcutReportRow } from "@shared/settings/shortcuts";

/** 知らせる一覧の 1 行（どこでも効く・既定のまま・変えられるキー。要るものはテストが渡す） */
export function makeShortcutRow(patch: Partial<ShortcutReportRow> = {}): ShortcutReportRow {
  const keys = patch.keys ?? ["⌘N"];
  return { group: "チャット", title: "新しいチャット", where: "どこでも", keys, each_keys: keys, default_keys: [], changed: false, changeable: true, ...patch };
}
