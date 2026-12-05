// github のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）
import { localKey } from "@/foundation/ui/commands";

export const githubKeys = {
  /**
   * GitHub に書く Markdown の欄（GitHubMarkdownField）で、送るボタンがある欄だけ（コメント・スレッドへの返信は送る、新しい issue の本文は作る、
   * PR の行のコメントはレビューにためる。レビューの本文は送り方を選ぶので効かない）。Enter は改行
   */
  submit: localKey({ id: "github.submit", title: "GitHub のコメント・issue を送る", keys: "mod+Enter", where: "GitHub の書く欄" }),
  /** GitHub の画面の一覧の上の検索の欄で（打つのが止まるのを待たずに当てる。チップも合わせて変わる） */
  applySearch: localKey({ id: "github.applySearch", title: "GitHub の検索をすぐ当てる", keys: "Enter", where: "GitHub の検索欄" }),
  /** ワークツリーの PR の「マージ済み」「閉じた」の印にピントがあるとき（押すのと同じ。印を置いたチャットの行・カードには渡さない） */
  openPrNotice: localKey({ id: "github.openPrNotice", title: "ワークツリーを片付ける確認を開く", keys: ["Enter", " "], where: "PR の印", typing: false }),
};
