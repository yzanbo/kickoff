// database の画面の保存（キーは kickoff:database:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { arrayOf, defineSettings, family, flag, json, number, single, text } from "@/foundation/ui/storage";
import { parseDbPins } from "./dbPins";
import { NO_DB_TABS, parseDbClientTabs } from "./dbClientTabs";

export const storage = defineSettings("database", {
  /** DB クライアントの右のタブと表示中のタブ（置き場所ごと: ツールパネル side-<ID>・その別ウィンドウ window-<ID>・全 DB all-<ID>） */
  tabs: family(json(parseDbClientTabs, NO_DB_TABS, (v) => v.tabs.length === 0), { ids: true }),
  /** DB クライアントの左の木で開いている階層（置き場所ごと。階層のキーの列。空ならキーごと消す） */
  treeOpen: family(arrayOf((v) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined)), { ids: true }),
  /** DB クライアントの左の木のピン留め（プロジェクトごと。どの置き場所でも同じ。留めた順） */
  pins: family(json(parseDbPins, [], (v) => v.length === 0), { ids: true }),
  /** SQL のタブの書きかけの SQL（キーは「置き場所:タブのキー」。タブを閉じたら消す。アプリを閉じても残す。打った文は state/sqlDrafts.ts を通す） */
  sqlDraft: family(text(), { ids: true }),
  /** DB クライアントの左の一覧の幅（どの置き場所でも同じ） */
  listWidth: number(260),
  /** SQL のタブの入力欄の高さ（タブの中の割合 %。どの SQL のタブでも同じ） */
  sqlEditorHeight: number(40),
  /** DB クライアントの左の一覧を隠しているか（どの置き場所でも同じ。狭い所ではいつも隠してパンくずにする） */
  listHidden: flag(false),
  /** 全 DB の画面で開いている接続（state/allDbSelection.ts の「プロジェクト:接続」。ツールパネルの DB とは別に覚える） */
  allSelected: single(text(), { ids: true }),
  /** 全 DB の画面の左の欄の並びの幅と、隠しているか（右に DB クライアントを丸ごと置くので狭め） */
  allListWidth: number(300),
  allListHidden: flag(false),
});
