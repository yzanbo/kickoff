// いまのショートカットの一覧をコアに知らせる（AI の list_shortcuts が読む。コアは覚えるだけ）:
// 開いたとき・変えたキーが変わったとき（ほかのウィンドウで変えたときも）・ほかのアプリの上でも効くキー（アプリの設定）が変わったとき・
// コアにつなぎ直したとき（コアが起動し直すと忘れるため）
import { useEffect } from "react";
import { commands, readKeyOverrides, subscribeKeyOverrides } from "@/foundation/ui/commands";
import { onServerOpen } from "@/foundation/ui/api/events";
import { settingsStore } from "@/foundation/ui/settings/appSettings";
import { shortcutsApi } from "@/features/settings/ui/api";
import { globalKeyRows } from "@/features/settings/ui/points";
import { globalKeyReportRows, shortcutReportRows } from "./shortcutsModel";

/** 最後に知らせた、ほかのアプリの上でも効くキー（アプリの設定はほかの項目でも変わるので、キーが変わったときだけ知らせ直す） */
let lastGlobal: string | null = null;

/** ほかのアプリの上でも効くキーの行（アプリの設定が届く前は空） */
function globalRows() {
  const settings = settingsStore.get().data;
  return settings ? globalKeyReportRows(globalKeyRows.items(), settings) : [];
}

/** 一覧を全部知らせる（届かなければ次の知らせ・つなぎ直しで送り直すので、失敗は捨てる） */
function report(): void {
  const global = globalRows();
  lastGlobal = JSON.stringify(global);
  const rows = [...shortcutReportRows(commands.items(), readKeyOverrides()), ...global];
  void shortcutsApi("PUT /api/shortcuts", { body: { rows } }).catch(() => {});
}

/** メインのウィンドウの殻で呼ぶ（一覧は 1 つなので、別ウィンドウからは知らせない） */
export function useShortcutsReport(): void {
  useEffect(() => {
    report();
    const offKeys = subscribeKeyOverrides(report);
    const offOpen = onServerOpen(report);
    const offSettings = settingsStore.subscribe(() => {
      if (JSON.stringify(globalRows()) !== lastGlobal) report();
    });
    return () => {
      offKeys();
      offOpen();
      offSettings();
    };
  }, []);
}
