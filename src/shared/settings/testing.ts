// 設定の機能のテストのデータ（テストからだけ使う）
import type { ShortcutReportRow } from "@shared/settings/shortcuts";
import { CHAT_ONLY_INITIAL, PROVIDER_BASE_CHAT_OPTIONS, type ChatOptions } from "@shared/settings/types";

/** 知らせる一覧の 1 行（どこでも効く・既定のまま・変えられるキー。要るものはテストが渡す） */
export function makeShortcutRow(patch: Partial<ShortcutReportRow> = {}): ShortcutReportRow {
  const keys = patch.keys ?? ["⌘N"];
  return { group: "チャット", title: "新しいチャット", where: "どこでも", keys, each_keys: keys, default_keys: [], changed: false, changeable: true, ...patch };
}

/** チャットの選択の初め（どれも指定しない） */
export const BASE_CHAT_OPTIONS: ChatOptions = { ...CHAT_ONLY_INITIAL, ...PROVIDER_BASE_CHAT_OPTIONS };
