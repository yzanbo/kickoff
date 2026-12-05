// conversation（会話の画面）のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// 自分の発言を書き直す欄（吹き出しの中）は、ほかの書き直しの欄と同じ composer の宣言（composerKeys.saveEdit・cancelEdit）を読む
import { localKey } from "@/foundation/ui/commands";

export const conversationKeys = {
  /** 承認のカードの拒否の理由の欄で（理由も添付もなければ理由なしで拒否する。アップロードの途中・送っている間は何もしない） */
  deny: localKey({ id: "conversation.deny", title: "承認を拒否する", keys: ["Enter", "mod+Enter"] }),
  /** 承認のカードの拒否の理由の欄で（書いた理由と添付は残す。パネルを閉じるキーには渡さない） */
  denyBack: localKey({ id: "conversation.denyBack", title: "拒否の理由から戻る", keys: "Escape" }),
  /** AI からの質問の「その他」の欄で（1 問ずつなら次の質問へ、すべて並べているなら回答する。回答できないときは何もしない） */
  answerOther: localKey({ id: "conversation.answerOther", title: "質問の「その他」の回答を決める", keys: ["Enter", "mod+Enter"] }),
};
