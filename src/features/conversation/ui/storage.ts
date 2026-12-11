// conversation の画面の保存（キーは kickoff:conversation:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { arrayOf, choice, defineSettings, draftText, family, flag, json, list, recordOf, single, text } from "@/foundation/ui/storage";
import { parseAttachments } from "@shared/chat/storedAttachments";
import { parseApprovalDraft } from "./storedApprovalDrafts";
import { NO_CHILD_CHOICE, parseChildChoice } from "./storedChildChoice";

export const storage = defineSettings("conversation", {
  /** チャットごとの、手で隠した ToDo の一覧（その一覧の印 todoSignature。一覧が書き換わったらまた出す） */
  todoHidden: family(text(), { ids: true }),
  /** 読んでいる指示を、1 行にたたまず全文で出すか（どのチャットでも同じ） */
  readingPromptExpanded: single(flag(), { storedAs: "sticky-prompt-expanded" }),
  /** チャットの見出しの行で隠している項目（chatHeaderItems.ts の CHAT_HEADER_ITEMS。チャットの見出しの右クリックの「チャット画面表示」→「見出しに出す項目」。初めはプロジェクト・会話 / 動きの切り替え・文字の大きさ・ターン数・API 換算を隠す。どのチャットでも同じ） */
  headerHidden: list(["project", "showing", "fontSize", "turns", "cost"]),
  /** 見出しの行の項目の並び（チャットの見出しの右クリックの「チャット画面表示」→「見出しに出す項目」で、まとまりの中をドラッグで並べ替える。chat/pane/chatHeaderItems.ts。空なら初めの並び） */
  headerOrder: list(),
  /** 会話の文字の大きさ（5 段階。chat/pane/chatFontSize.ts。見出しの行のボタン・見出しと会話の右クリックの「チャット画面表示」・設定の「表示」。どのチャットでも同じ。初めは標準） */
  fontSize: choice(["xs", "sm", "md", "lg", "xl"], "md"),
  /** AI からの質問が複数あるときの出し方（steps = 1 問ずつ / all = すべて並べる） */
  questionLayout: choice(["steps", "all"], "steps"),
  /** 親のチャットごとの、新しい子チャットの最初の指示の書きかけ（作った・親を消したら消す。screens/newChildDraft.ts） */
  newChildDraft: family(text(), { ids: true }),
  /** 親のチャットごとの、新しい子チャットの入力欄に添付して送る前のもの（アップロード済み。形の合わないものは捨てる） */
  newChildAttachments: family(arrayOf(parseAttachments), { ids: true }),
  /** 親のチャットごとの、新しい子チャットで選び直した AI と会話を引き継ぐか（選んでいなければ省く。文と一緒に残し、作ったら消す） */
  newChildChoice: family(json(parseChildChoice, NO_CHILD_CHOICE, (v) => v.provider === undefined && v.inherit === undefined), { ids: true }),
  /** 送った発言の書き直し（キーは「チャット:発言の ID」。ある = 書き直しの欄を開いている。送り直した・やめた・チャットを消したら消す。messages/UserMessage.tsx） */
  bubbleEdit: family(draftText(), { ids: true }),
  /** チャットごとの、回答待ちのカードの書きかけ（承認の ID → 質問の入力・拒否の理由。答えた・一覧から消えた・チャットを消したら消す。approvals/approvalDraftStore.ts） */
  approvalDraft: family(recordOf(parseApprovalDraft), { ids: true }),
  /** 会話の横幅を広げるか（どのチャットでも同じ。初めは広げる） */
  wide: flag(true),
  /** 読んでいる指示を出さないか（設定の「表示」。どのチャットでも同じ。初めは出す） */
  readingPromptHidden: single(flag(false), { storedAs: "sticky-prompt-hidden" }),
  /** チャットの見出しの行を隠すか（見出しと会話の右クリックの「チャット画面表示」・設定の「表示」・⌥⌘T。どのチャットでも同じ） */
  headerRowHidden: flag(),
  /** チャットの見出しのグループ・作業場所のバッジを色付きで表示するか（見出し・会話の何もないところの右クリック・設定の「表示」。どのチャットでも同じ。初めは色付き） */
  headerBadgeColors: flag(true),
});
