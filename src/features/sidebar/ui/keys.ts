// sidebar のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf で読む）。
// チャットの行を開く・名前を変えるキーは、一覧の物と同じ itemKeys を読む（chatList の chatItemProps）
import { localKey } from "@/foundation/ui/commands";

/**
 * サイドバーのプロジェクトとチャットの一覧にピントがあるとき（入力欄・メニューの中は除く）。チャットの行を画面の並びで移り、端では回り込む
 * （チャットの行にピントがなければ、次で先頭・前で最後）
 */
export const sidebarKeys = {
  nextChat: localKey({ id: "sidebar.nextChat", title: "次のチャットの行へ", keys: "ArrowDown", where: "サイドバー", typing: false }),
  previousChat: localKey({ id: "sidebar.previousChat", title: "前のチャットの行へ", keys: "ArrowUp", where: "サイドバー", typing: false }),
  /** 移る前の行と移った先の行を、選んだものに足す（⌘ / Shift ＋クリックと同じ複数選択） */
  selectNextChat: localKey({ id: "sidebar.selectNextChat", title: "次のチャットの行も選ぶ", keys: "shift+ArrowDown", where: "サイドバー", typing: false }),
  /** 移る前の行と移った先の行を、選んだものに足す（⌘ / Shift ＋クリックと同じ複数選択） */
  selectPreviousChat: localKey({ id: "sidebar.selectPreviousChat", title: "前のチャットの行も選ぶ", keys: "shift+ArrowUp", where: "サイドバー", typing: false }),
};
