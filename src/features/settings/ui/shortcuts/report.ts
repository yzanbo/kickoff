// いまのショートカットの一覧をコアに知らせる（AI の list_shortcuts が読む。コアは覚えるだけ）:
// 開いたとき・変えたキーが変わったとき（ほかのウィンドウで変えたときも）・コアにつなぎ直したとき（コアが起動し直すと忘れるため）
import { useEffect } from "react";
import { commands, readKeyOverrides, subscribeKeyOverrides } from "@/foundation/ui/commands";
import { onServerOpen } from "@/foundation/ui/api/events";
import { shortcutsApi } from "@/features/settings/ui/api";
import { shortcutReportRows } from "./shortcutsModel";

/** 一覧を全部知らせる（届かなければ次の知らせ・つなぎ直しで送り直すので、失敗は捨てる） */
function report(): void {
  const rows = shortcutReportRows(commands.items(), readKeyOverrides());
  void shortcutsApi("PUT /api/shortcuts", { body: { rows } }).catch(() => {});
}

/** メインのウィンドウの殻で呼ぶ（一覧は 1 つなので、別ウィンドウからは知らせない） */
export function useShortcutsReport(): void {
  useEffect(() => {
    report();
    const offKeys = subscribeKeyOverrides(report);
    const offOpen = onServerOpen(report);
    return () => {
      offKeys();
      offOpen();
    };
  }, []);
}
