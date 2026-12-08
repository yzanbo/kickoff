/**
 * まだ機能ごとの ui/storage.ts に配っていない保存の宣言（0018 の P4-2b で 135 を配った残りの 20。P6-3a でチャットの書きかけ 2 つを composer へ、P6-4h で子チャットを作ったときの開き方を chat へ、P7-4c で設定の画面の 10 を持ち主へ移して 5、P8-4n で DB のタブ・GitHub で開いているものを持ち主へ移して 3）。どれも、表の持ち主の機能より下の機能・設定の画面が
 * 読んでいて、持ち主へ移すと逆向きの import が増えるもの（読み手を直すときに持ち主へ移す: パネルの surfaces・PaneTabBar は 07）。キーは前の名前のまま。宣言は群 legacyKeys.ts に包んで起動の片付けに渡す。
 * プロジェクト・チャット・グループなどの ID を、キーか値に含むものは ids を付ける（DB を作り直したら、起動したときに捨てる）
 */
import { defineSetting, defineSettingFamily, flag } from "./settings";

/** タブをまとめたときのまとまりに色を付けるか（チップ・タブの線。サイドバーのまとまりと同じ色。すべての欄で共通。初めは付ける） */
export const PANEL_TAB_GROUP_COLORS = defineSetting("kickoff:panel-tab-group-colors", flag(true));
/** プロジェクトごとの、ツールパネルを開いているか（キーは前の名前のまま。保存した値を引き継ぐため） */
export const toolPanelOpen = defineSettingFamily("kickoff:project-chat-open:", flag(), { ids: true });
