import type { ChatOptionsPatch, EffortLevel, PermissionMode, ProviderId, RunOptionsPatch, WorkflowSize } from "@shared/settings/types";
import type { CompactTrigger } from "@shared/ai/turnEvents";
import type { MessageMarks } from "./chatEvent";
import type { ChatTask } from "./chatTask";
import type { MoveReservation } from "./reservation";

// チャット（エージェントとの会話）: 実行ごとの選択肢・カンバンの列・エージェントの状態・記録されるイベント
/** 実行ごとに選べるオプション（チャット欄の選択）と、その一部（定義は値の一覧の隣 @shared/settings/types。設定・AI の画面も読む） */
export type { ChatOptions, ChatOptionsPatch, RunOptionsPatch } from "@shared/settings/types";

/** 名前が空のチャット（文字を書かずに添付だけで送ったときなど）の代わりの名前（画面・ノート・会話の書き出しで共通。New Chat・No Chat Group とそろえて英語） */
export const UNTITLED_CHAT_TITLE = "Untitled Chat";

/** 名前が空のチャットを、AI に返す文の中で呼ぶ名前（画面の名前とは分ける） */
const UNTITLED_FOR_AI = "（名前なし）";

/** 文の中のチャットの名前（前後の空白を除き、空なら ai は「（名前なし）」・ui は UNTITLED_CHAT_TITLE） */
export function chatName(chat: string | { title: string }, audience: "ai" | "ui"): string {
  const title = typeof chat === "string" ? chat : chat.title;
  return title.trim() || (audience === "ai" ? UNTITLED_FOR_AI : UNTITLED_CHAT_TITLE);
}

/** チャットの名前の文字数の上限（コアの入力の検証・AI がチャットの名前を変えるツール・画面の名前の欄で共通） */
export const CHAT_TITLE_MAX = 100;

/**
 * カンバンの列。人は動かさず、AI の状態から決まる（boardColumnOf）:
 * 作業中（考えている・順番待ち）→ 回答待ち（承認・質問に答えてほしい）→ 未読（作業が終わった。まだ見ていない）→ 既読（見た）→ 失敗（失敗して、まだ手当てしていない）。
 * 終わったかどうかより、終わった結果を見たかどうかを分ける（見ていないものを「完了」と呼ばない）。並びは @shared/chatList/urgency.ts の URGENCY_ORDER
 */
export type BoardColumn = "running" | "needs_input" | "unread" | "read" | "failed";

/**
 * エージェント自身の状態（状態の分け方に合わせる）。足すときに直す所は `docs/chat-lists.md`。
 * needs_input: 承認・回答待ち / failed: 失敗して、まだ手当てしていない（読んだあとも残る） / running: 作業中 / unread: 終わってまだ見ていない（未読）/ read: 見た（既読）
 */
const AGENT_STATES = ["needs_input", "failed", "unread", "running", "read"] as const;
export type AgentState = (typeof AGENT_STATES)[number];

/** チャットの状態（いまの作業、なければ最後の作業の終わり方）。承認・質問の回答待ちは状態に持たず、回答待ちの一覧から決める（shared/chat/state.ts の agentStateOf） */
const CHAT_STATUSES = ["running", "completed", "failed", "cancelled"] as const;
export type ChatStatus = (typeof CHAT_STATUSES)[number];
/**
 * 失敗の扱い（最後の作業が失敗したときに、その失敗をどう見せるか。chats.failure_handling）。null は本当の失敗（手当てするまで「失敗」）か、失敗でない。
 * awaiting_resume: 通信が戻る・使用枠が戻るのを待って自動で再開する（失敗と見せず、ふつうの未読 → 既読）/ acknowledged: 人が「既読にする」などで確認した。
 * 終わり方（status = failed）は書き換えず、この値だけで見せ方を変える（AI に見せる状態は本当の終わり方のまま）
 */
export const FAILURE_HANDLINGS = ["awaiting_resume", "acknowledged"] as const;
export type FailureHandling = (typeof FAILURE_HANDLINGS)[number];
export interface Chat {
  id: number;
  project_id: number;
  provider: ProviderId;
  title: string;
  status: ChatStatus;
  session_id: string | null;
  model: string | null;
  /** 推論の深さ（null なら指定しない＝モデルの既定） */
  effort: EffortLevel | null;
  permission_mode: PermissionMode;
  /** このチャットでコマンドの砂場を使うか（作成時の既定または途中変更した値） */
  sandbox_enabled: boolean;
  /** このチャットで Kickoff の編集先の制限を使うか（作成時の既定または途中変更した値） */
  edit_scope_enabled: boolean;
  /** ファストモードを指定したか */
  fast_mode: boolean;
  /** ultracode をオンにしたか（対応していないモデルでは残したまま効かせない。@shared/ai/ultracode） */
  ultracode: boolean;
  /** ワークフローの規模の目安（null なら Claude Code の設定に従う） */
  workflow_size: WorkflowSize | null;
  /** 自動圧縮の上限（トークン数。null ならその AI・モデルの既定） */
  auto_compact_tokens: number | null;
  cost_usd: number;
  num_turns: number;
  /** 最後の作業が失敗したときの理由（なければ null） */
  error: string | null;
  /** AI の作業が終わって、まだ開いて確認していない */
  unread: boolean;
  /** 失敗の扱い（null = 本当の失敗か、失敗でない。作業が始まる・状態が変わると消える） */
  failure_handling: FailureHandling | null;
  /** アーカイブした日時（null なら一覧に出す） */
  archived_at: string | null;
  /** サイドバーのプロジェクトの上に固定したか */
  pinned: boolean;
  /** 手動の並び（サイドバーの並び順「手動順」。プロジェクトの中で小さいほど上。null = まだ並べていない新しいチャットで、手動順ではいちばん上） */
  position: number | null;
  /** 自分で作ったグループ（null ならグループなし） */
  group_id: number | null;
  /** 作業場所（git のワークツリーのフォルダ。null ならプロジェクトのフォルダ＝本体） */
  worktree_path: string | null;
  /** 最後に送ったときに作業していたブランチ（ワークツリーを片付けても残す。分からなければ null） */
  branch: string | null;
  /** ワークツリーを片付けて本体に戻したとき、片付けたワークツリーのブランチ（次に送る・作業場所を移すまで。チップは本体のまま、説明にだけ出す。片付けていなければ null） */
  finished_worktree_branch: string | null;
  /** いまの作業（最後に送ったもの）を始めた時刻（まだ一度も動いていなければ null） */
  turn_started_at: string | null;
  /** 最後の応答の時点でコンテキストに入っていたトークン数と、その上限（まだ応答がなければ null） */
  context_tokens: number | null;
  context_window: number | null;
  /**
   * AI が知らせた、自動圧縮の枠・始まる位置（トークン数）と、AI の側で有効か（実測。知らせる AI だけ。まだ・当てにならなくなったら null）。
   * 位置だけがないことがある
   */
  context_auto_compact_window: number | null;
  context_auto_compact_threshold: number | null;
  context_auto_compact_enabled: boolean | null;
  /** 親のチャット（子チャットのとき。null なら親のないふつうのチャット。子チャットはサイドバー・ボードに並べず、親の中から開く） */
  parent_chat_id: number | null;
  /** 親の会話のどの記録（発言・返答）から聞いたか（子チャットで、聞いた位置が分かるとき） */
  parent_event_id: number | null;
  /**
   * ノートのチャット（ノートの右の欄で話す、ノートごとに 1 つのチャット）のノート（ノートのフォルダからの相対パス）。null ならふつうのチャット。
   * サイドバー・ボードに並べず、そのノートの右の欄から開く
   */
  note_path: string | null;
  /** Git で管理していないファイルだけを書けるチャット（ワークツリーの実行環境の［AI で整える］。AI のファイルの書き込みを守りで断る） */
  untracked_only: boolean;
  /** 結び付いた GitHub の issue・PR のリポジトリ（「持ち主/名前」）と番号（どちらも null なら結び付いていない。issue と PR の番号はリポジトリの中で重ならないので種類は持たない） */
  github_repo: string | null;
  github_number: number | null;
  github_kind: GitHubKind | null;
  created_at: string;
  /** 最後に動いた時刻（作った・送った・状態が変わったときに進む。一覧の並び順。印・固定・グループ・作業場所の変更では進めない） */
  active_at: string;
  /** つながっているタスク（直につないだ・親から引き継いだ・タスクのフォルダの中のノートのチャット。どれでもなければ null。決めるのはタスクの機能） */
  task: ChatTask | null;
}

/** チャットの変更（PATCH /api/chats/:chatId。書いた項目だけ変える。group_id が null ならグループなし。作業中はアーカイブできない） */
export interface ChatPatch {
  title?: string;
  group_id?: number | null;
  pinned?: boolean;
  archived?: boolean;
  /** アーカイブするとき、作業場所を移す予約（子孫のものも）があれば取りやめる（省けば、予約があると 409） */
  cancel_reservations?: boolean;
}

/** チャットの制限の変更（PUT /api/chats/:chatId/restrictions。ローカル Mac 専用。少なくとも 1 項目を指定する） */
export interface ChatRestrictionsBody {
  sandbox_enabled?: boolean;
  edit_scope_enabled?: boolean;
}

/** GitHub の issue と PR の種類（チャットの結び付き・GitHub の画面の一覧の切り替え） */
export const GITHUB_KINDS = ["issue", "pr"] as const;
export type GitHubKind = (typeof GITHUB_KINDS)[number];
export const GITHUB_KIND_LABELS: Record<GitHubKind, string> = { issue: "issue", pr: "PR" };

/** チャットと GitHub の issue・PR の結び付き（PUT /api/chats/:chatId/github の本文・新しいチャットの github） */
export interface GitHubLink {
  /** 「持ち主/名前」 */
  repo: string;
  number: number;
  kind: GitHubKind;
}

/**
 * 送る指示（続き・止めずに伝える・送信待ちで同じ形。チャットを作るときは FirstMessageBody）。文が空でも、添付があれば送れる。
 * user_view は送った時点の画面の様子（この Mac の画面から送ったときだけ。形を確かめて覚えるのは userView。AI の get_user_view が読む）
 */
export interface MessageBody {
  text?: string;
  options?: RunOptionsPatch;
  attachments?: Attachment[];
  user_view?: unknown;
}

/** チャットを作る最初の指示（新しいチャット・ノートのチャット・サブエージェントに聞く子チャット）。チャットが持つ選択をすべて決められる */
export interface FirstMessageBody extends MessageBody {
  options?: ChatOptionsPatch;
}

/** フィード（全プロジェクトの画面）の 1 件: チャットごとの、メインエージェントの最新の返答の初めの部分 */
export interface FeedItem {
  chat_id: number;
  event_id: number;
  /** 返答の初めの部分（FEED_TEXT_LIMIT 文字まで。長ければ末尾に …） */
  text: string;
  created_at: string;
}

/** フィードに載せる返答の文字数 */
export const FEED_TEXT_LIMIT = 400;

/** チャットのやり取りの検索結果（1 件 = 1 つの発言） */
export interface SearchHit {
  event_id: number;
  chat_id: number;
  project_id: number;
  chat_title: string;
  /** user: 自分の発言 / text: AI の返答 / visual: AI が描いた図の前の文・題名 */
  type: "user" | "text" | "visual";
  /** キーワードの前後を切り出した文（match_start〜match_end がキーワード） */
  snippet: string;
  match_start: number;
  match_end: number;
  created_at: string;
}

/**
 * 送信待ちに指示の代わりに挟む行の種類（compact: 会話を圧縮する / clear: コンテキストを消去する = 次の指示から新しい会話で始める）。
 * 画面の文言は QUEUE_ACTION_LABELS
 */
export const QUEUE_ACTIONS = ["compact", "clear"] as const;
export type QueueAction = (typeof QUEUE_ACTIONS)[number];
export const QUEUE_ACTION_LABELS: Record<QueueAction, string> = { compact: "会話を圧縮", clear: "コンテキストを消去" };

/**
 * 送信待ち行に付ける、送る直前の照らし合わせの印（queue.reserved とは独立して持つ）。kind ごとに登録された ChatQueueGate が送る直前に確かめ、
 * 合わなければ送らずに送信待ちから外して知らせを残す。label は外したときの知らせなどに使う呼び名
 */
export interface QueueGateMeta {
  kind: string;
  label: string;
  payload: Record<string, unknown>;
}

/**
 * 一続きの作業（あるターンと、それを自動の再開・再開しますかの確かめ・起動したときの確かめで続けたターンをまとめたもの）の ID と始まった時刻。
 * 続きのターンは同じものを引き継ぎ、新しい指示（人・送信待ち・ボタンの依頼）で新しくする。chats に保存し、起動し直しても残す
 */
export interface WorkChain {
  id: string;
  started_at: string;
}

/**
 * 作業中のチャットに送った、次の指示の待ちの列（送信待ち）の 1 件（いまの作業が終わったら順に送る。出す箱 chat_outbox に保存する）。
 * compact なら、指示の代わりに会話を圧縮する行（そこまで送ったら会話を要約してコンテキストを空け、終わったら続きを送る）。
 * clear なら、コンテキストを消去する行（そこまで送ったら、次の指示から新しい会話で始める。記録は残る）。どちらも文・添付・選択は空
 */
export interface QueuedMessage extends MessageMarks {
  id: string;
  text: string;
  attachments: Attachment[];
  options: RunOptionsPatch;
  created_at: string;
  compact?: boolean;
  /**
   * 圧縮の行のうち、圧縮前指示の作業はもう終わっていて、圧縮だけが残っているものの始まり方（プロジェクトの信頼で留めた続けての圧縮）。
   * そこまで来たら圧縮前指示を送り直さずに、この始まり方で圧縮する。ない行は、圧縮前指示があれば先に送る
   */
  compact_trigger?: CompactTrigger;
  clear?: boolean;
  /** 圧縮後指示（圧縮のあとに送る設定・プロジェクトの指示。送ると「圧縮後指示」のバッジ付きの発言になり、AI には前置きを付けて送る） */
  post_compact?: boolean;
  /** 送る直前の照らし合わせの印（タスクの依頼など独立行として扱い、まとめる結合から除外する） */
  gate?: QueueGateMeta;
  /** 止まった作業の続き（自動の再開・起動したときの確かめで続ける指示・圧縮後指示・予約した移動のあとの続き）が引き継ぐ一続きの作業（ほかは新しく始める） */
  work_chain?: WorkChain;
  /** 作業場所を移してから送る予約（reservation.ts） */
  move?: MoveReservation;
}

/**
 * 「AI に渡す」で取ったもの（capture の添付）の出どころの種類。チップのアイコン・見出しの名前・外から来た中身かは `@shared/attachment/sources` の表で決める
 */
export const ATTACHMENT_SOURCE_TYPES = ["github_issue", "github_pull", "github_review", "db_failure", "browser_console", "browser_screen", "browser_selection", "terminal", "docker_logs", "ci_log"] as const;
export type AttachmentSourceType = (typeof ATTACHMENT_SOURCE_TYPES)[number];

/** capture の添付の出どころ（種類・チップと見出しに出す名前「#12 ログインで落ちる」・元を開くリンク） */
export interface AttachmentSource {
  type: AttachmentSourceType;
  label: string;
  url: string | null;
}

interface AttachmentBase {
  id: string;
  name: string;
  mime: string;
  size: number;
}

/** 📎・ドラッグ＆ドロップ・貼り付けで付けたファイル（保存先 uploads のファイル。AI には保存先のパスを書き添える） */
export interface FileAttachment extends AttachmentBase {
  kind: "file";
}

/**
 * ノートの添付（チャットのプロジェクトのノート。note はノートのフォルダからの相対パス）。付けたときの中身の写しを保存先に置き（id がその写し）、
 * 送るときは写しのパスと元のノートのパスを AI に伝える（頼まれたら元のノートを書き換えてよい）。taken_at は写した時刻
 */
export interface NoteAttachment extends AttachmentBase {
  kind: "note";
  note: string;
  taken_at: string;
}

/**
 * 「AI に渡す」で押したときの中身をファイルにしたもの（issue・PR・DB のつながらない様子など）。中身はコアが鍵らしい値を伏せ（redacted は伏せた数）、
 * 大きすぎれば頭と終わりを残して切ってから（truncated。original_size は切る前のバイト数）保存先に置く
 */
export interface CaptureAttachment extends AttachmentBase {
  kind: "capture";
  source: AttachmentSource;
  taken_at: string;
  truncated: boolean;
  original_size: number;
  redacted: number;
}

/** チャットの添付（種類 kind で分ける） */
export type Attachment = FileAttachment | NoteAttachment | CaptureAttachment;
