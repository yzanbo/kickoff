// キーの登録の一覧の保存（利用者が変えたキー）。判定と表示（commands.ts）・設定の「ショートカット」の欄が読む。
// 本体と別ウィンドウは同じ値を読み、変えるとほかのウィンドウにも伝わる（storage のイベント）
import { defineSettings, record } from "@/foundation/ui/storage";

/** 1 つの項目に覚えるキーの数の上限（1〜9 をまとめて持つ項目は、修飾キーの組ごとに 9 つ） */
const MAX_KEYS = 64;
/** 1 つのキーの書き方の長さの上限 */
const MAX_COMBO_LENGTH = 64;

/** 保存したキーの並び（キーの書き方の配列。空の並び = キーを全部外した） */
const isKeyList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length <= MAX_KEYS && value.every((combo) => typeof combo === "string" && combo.length > 0 && combo.length <= MAX_COMBO_LENGTH);

export const storage = defineSettings("commands", {
  /**
   * 利用者が変えたキー（項目の id → その項目のいまのキーの全部）。既定と同じに戻した項目は消す
   * （変えていない項目は、Kickoff の既定のキーが変わったら新しい既定に付いていく）
   */
  keys: record(isKeyList),
});
