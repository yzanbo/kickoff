// composer（チャット欄と文を書く欄）のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// 書き直しの欄（送信待ちの指示・自分の発言・預かった指示）は queue・conversation・compact に分かれているが、どれも文を書く欄（useMessageField・Composer）の
// 上に作るので、書き直しを保存する・やめるはここに置いて共有する（呼ぶ側が useMessageField の keys に渡す）
import { fixedKey, localKey } from "@/foundation/ui/commands";

export const composerKeys = {
  /** チャット欄で。作業中・送信待ちがあるときは、チャット欄の「いま / あとで」の切り替えのとおりに送る（/ と @ の候補を出していれば、候補を入れる） */
  send: localKey({ id: "composer.send", title: "送る", keys: "Enter", where: "チャット欄" }),
  /** チャット欄で（作業していなくて送信待ちもなければ、ふつうに送る） */
  sendNow: localKey({ id: "composer.sendNow", title: "作業中なら「いま」で送る", keys: "mod+Enter", where: "チャット欄" }),
  /** チャット欄で（作業していなくて送信待ちもなければ、ふつうに送る） */
  sendLater: localKey({ id: "composer.sendLater", title: "「あとで」で送る", keys: "mod+shift+Enter", where: "チャット欄" }),
  /** 文を書く欄（チャット欄・書き直しの欄・回答の欄）で。入力欄の既定の動きで、Kickoff は判定しない */
  newline: fixedKey({ id: "composer.newline", title: "改行", keys: "shift+Enter", where: "文を書く欄" }),
  /** チャット欄が空か、呼び出した発言を書き換えずに出している間（複数行の文では、キャレットが 1 行目にあるとき） */
  recallOlder: localKey({ id: "composer.recallOlder", title: "前に送った発言を呼び出す", keys: "ArrowUp", where: "チャット欄" }),
  /** 呼び出した発言を書き換えずに出している間（複数行の文では、キャレットが最後の行にあるとき。いちばん新しい発言の先は、呼び出す前の空の欄） */
  recallNewer: localKey({ id: "composer.recallNewer", title: "新しい方の発言に戻る", keys: "ArrowDown", where: "チャット欄" }),
  /** チャット欄で、作業中のとき（1 回目は「もう一度押すと中断」と出すだけ。作業中でなければ、パネルを閉じるキーに任せる） */
  stop: localKey({ id: "composer.stop", title: "作業を中断する（2 回押す）", keys: "Escape", where: "チャット欄" }),
  /** チャット欄の文を書く欄で（そのモデルで選べるものだけを順に） */
  cyclePermission: localKey({ id: "composer.cyclePermission", title: "権限モードを順に切り替える", keys: "shift+Tab", where: "チャット欄" }),
  /** チャット欄で / と @ の候補を出しているとき（候補を選ぶのは候補の一覧のキー picker.next・picker.previous） */
  acceptSuggestion: localKey({ id: "composer.acceptSuggestion", title: "候補を入れる", keys: ["Enter", "Tab"], where: "チャット欄の候補", required: true }),
  /** チャット欄で / と @ の候補を出しているとき（同じ所で打ち続けている間は出さない。パネルを閉じるキーには渡さない） */
  closeSuggestions: localKey({ id: "composer.closeSuggestions", title: "候補を閉じる", keys: "Escape", where: "チャット欄の候補", required: true }),
  /** チャット欄で（選んでいればその範囲、なければ全体を、チャットの AI の軽いモデルで要約する。⌘⇧S は別の操作が使う） */
  summarize: localKey({ id: "composer.summarize", title: "入力欄の文を要約する", keys: "alt+mod+code:KeyS", where: "チャット欄" }),
  /** 要約の案の欄で（案の欄の文で、要約に出した所を置き換える） */
  applySummary: localKey({ id: "composer.applySummary", title: "要約の案で置き換える", keys: "mod+Enter", where: "要約の案の欄", required: true }),
  /** 要約の案の欄で（案を捨てる。パネルを閉じるキーには渡さない） */
  dismissSummary: localKey({ id: "composer.dismissSummary", title: "要約の案をやめる", keys: "Escape", where: "要約の案の欄", required: true }),
  /** 書き直しの欄（送信待ちの指示・自分の発言・預かった指示）で。送信待ちの書き直しでは、保存していま送るキー（queue.saveEditAndSendNow）を先に見る */
  saveEdit: localKey({ id: "composer.saveEdit", title: "書き直しを保存", keys: ["Enter", "mod+Enter"], where: "書き直しの欄", required: true }),
  /** 書き直しの欄（送信待ちの指示・自分の発言・預かった指示）で（パネルを閉じるキーには渡さない） */
  cancelEdit: localKey({ id: "composer.cancelEdit", title: "書き直しをやめる", keys: "Escape", where: "書き直しの欄", required: true }),
};
