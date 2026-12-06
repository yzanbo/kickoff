// キーの登録の一覧の保存（利用者が変えたキー）。判定と表示（commands.ts）・設定の「ショートカット」の欄が読む。
// 本体と別ウィンドウは同じ値を読み、変えるとほかのウィンドウにも伝わる（storage のイベント）
import { defineSettings, record } from "@/foundation/ui/storage";
import { isKeyList } from "./keyCombo";

export const storage = defineSettings("commands", {
  /**
   * 利用者が変えたキー（項目の id → その項目のいまのキーの全部）。既定と同じに戻した項目は消す
   * （変えていない項目は、Kickoff の既定のキーが変わったら新しい既定に付いていく）
   */
  keys: record(isKeyList),
});
