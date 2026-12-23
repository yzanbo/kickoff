// queue（送信待ち）のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// 書き直しを保存する・やめるは、ほかの書き直しの欄と同じ composer の宣言（composerKeys.saveEdit・cancelEdit）を読む
import { localKey } from "@/foundation/ui/commands";

export const queueKeys = {
  /**
   * 送信待ちの指示を書き直す欄で（チャット欄の「いま」と同じ。作業中なら止めずにいまのやり取りに足す）。
   * 書き直しを保存するキー（composer.saveEdit）と重なっても、こちらを先に見る
   */
  saveEditAndSendNow: localKey({ id: "queue.saveEditAndSendNow", title: "送信待ちの書き直しを保存して、いま送る", keys: "mod+Enter", where: "送信待ちの書き直し" }),
  /** 送信待ちの行を選んでいるとき（ピントの場所によらない。ダイアログ・ポップオーバー・メニューが開いていれば、そちらを閉じるキーに任せる） */
  clearSelection: localKey({ id: "queue.clearSelection", title: "送信待ちの行を選ぶのをやめる", keys: "Escape", where: "送信待ちの行", typing: false }),
};
