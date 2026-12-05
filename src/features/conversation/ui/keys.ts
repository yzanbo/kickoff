// conversation（会話の画面）のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// 自分の発言を書き直す欄（吹き出しの中）は、ほかの書き直しの欄と同じ composer の宣言（composerKeys.saveEdit・cancelEdit）を読む。
// チャットの画面のキー（find・openPromptHistory・previousPrompt・nextPrompt・scrollToBottom）は useChatHotkey が、ピントがそのチャットにあるときだけ受ける
import { digitKeys, localKey } from "@/foundation/ui/commands";

export const conversationKeys = {
  /**
   * チャットの画面で（ピントがこのチャットの中にあるか、どこにもピントがなく最後に押したのがこのチャットのとき。ページの中を探すキーより先に受ける）。
   * 見出しの行の検索欄（隠していれば右上に浮かせた欄）にピントを移し、前に打った文を選ぶ
   */
  find: localKey({ id: "conversation.find", title: "このチャットの中を検索", keys: "mod+f", where: "チャットの画面" }),
  /** チャットの中の検索欄で（印も外す。パネルを閉じるキーには渡さない） */
  findClear: localKey({ id: "conversation.findClear", title: "検索の文を消してチャット欄へ戻る", keys: "Escape", where: "チャットの検索欄", required: true }),
  /** チャットの画面で、ピントがこのチャットの中にあるとき（指示の履歴を開いて絞り込みの欄にピントを置く。開いていれば 1 つ前の一致へ） */
  openPromptHistory: localKey({ id: "conversation.openPromptHistory", title: "指示の履歴を開く", keys: "ctrl+r", where: "チャットの画面" }),
  /** 指示の履歴の絞り込みの欄で（入力欄に入れるのは、候補を決めるキー picker.pick） */
  jumpToPrompt: localKey({ id: "conversation.jumpToPrompt", title: "指示の履歴で選んでいる指示へ移る", keys: "mod+Enter", where: "指示の履歴" }),
  /** チャットの画面で（ピントがこのチャットの中にあるとき。縦スライドのプロジェクトの切り替えより先に受ける。上に貼り付けた指示の帯の ↑ と同じ） */
  previousPrompt: localKey({ id: "conversation.previousPrompt", title: "前の自分の指示へ", keys: "mod+alt+ArrowUp", where: "チャットの画面" }),
  /** チャットの画面で（ピントがこのチャットの中にあるとき。縦スライドのプロジェクトの切り替えより先に受ける。上に貼り付けた指示の帯の ↓ と同じ） */
  nextPrompt: localKey({ id: "conversation.nextPrompt", title: "次の自分の指示へ", keys: "mod+alt+ArrowDown", where: "チャットの画面" }),
  /** チャットの画面で、上を読んでいるとき（ピントがこのチャットの中にあるとき。入力欄の中でも効く） */
  scrollToBottom: localKey({ id: "conversation.scrollToBottom", title: "一番下までスクロール", keys: "mod+ArrowDown", where: "チャットの画面" }),
  /** AI からの質問のカードで（1 問ずつ出しているか、質問が 1 つのとき。書く欄の中では効かない）。数字の n で、いまの質問の n 番目の選択肢（選択肢の番号の箱と同じ 1〜9） */
  pickChoice: localKey({ id: "conversation.pickChoice", title: "質問の選択肢を選ぶ", keys: digitKeys(""), digits: true, where: "質問のカード", typing: false }),
  /** 承認のカードの拒否の理由の欄で（理由も添付もなければ理由なしで拒否する。アップロードの途中・送っている間は何もしない） */
  deny: localKey({ id: "conversation.deny", title: "承認を拒否する", keys: ["Enter", "mod+Enter"], where: "拒否の理由の欄", required: true }),
  /** 承認のカードの拒否の理由の欄で（書いた理由と添付は残す。パネルを閉じるキーには渡さない） */
  denyBack: localKey({ id: "conversation.denyBack", title: "拒否の理由から戻る", keys: "Escape", where: "拒否の理由の欄", required: true }),
  /** AI からの質問の「その他」の欄で（1 問ずつなら次の質問へ、すべて並べているなら回答する。回答できないときは何もしない） */
  answerOther: localKey({ id: "conversation.answerOther", title: "質問の「その他」の回答を決める", keys: ["Enter", "mod+Enter"], where: "「その他」の欄", required: true }),
};
