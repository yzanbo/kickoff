// タスクの取り決めの型（ルートは src/features/tasks/core/routes.ts）。タスク = 番号付きのフォルダ（資料の置き場）と、DB に持つ管理の情報の組。
// 番号がタスクの ID（プロジェクトごとの通し番号）。名前は DB に持たず、フォルダの名前の番号より後ろを読む
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { Actor } from "@shared/foundation/actors";
import type { SendResult, TellResult } from "@shared/chat/send";
import type { Chat, ChatOptionsPatch } from "@shared/chat/types";
import type { TaskState } from "@shared/chat/chatTask";
import type { EffortLevel, ProviderId } from "@shared/settings/types";
import type { TaskBranchPrefixChoice } from "./branches";
import type { TaskClosing } from "./closing";
import type { TaskGitHubLink, TaskGitHubLinkKind } from "./githubLinks";
import type { TaskLock } from "./lock";
import type { TaskPromptKind } from "./prompts";
import type { FindingStatus, ReviewSide, TaskReview, TaskReviewFinding, TaskReviewViewpoint } from "./reviews";
import type { TaskStall } from "./stall";
import type { TaskStepList } from "./steps";
import type { ImplWorkplaceResolution, TaskWorkplace } from "./workplace";

export type { TaskState } from "@shared/chat/chatTask";

/** 変えたのは人か AI か（記録・チェック・確かめ。ノートの操作の知らせと同じ値なので土台に置く） */
export { ACTORS, ACTOR_LABELS, type Actor } from "@shared/foundation/actors";

/** ステップ（やる順の区切り。実装 N・修正 N のリストの行。完了条件は行に付けた印で決まる。レビューの観点はレビューの中に持つ） */
export interface TaskStep {
  id: number;
  text: string;
  /** 入っているリスト（TaskStepList の ID） */
  list_id: number;
  /** 完了条件の印（1 つのリストに 1 つ） */
  is_goal: boolean;
  /** チェックした時刻（null = まだ） */
  checked_at: string | null;
  /** チェックしたのは人か AI か（まだなら null） */
  checked_by: Actor | null;
}

/** 参考資料の種類 */
export const TASK_REF_KINDS = ["note", "task", "file", "url", "chat"] as const;
export type TaskRefKind = (typeof TASK_REF_KINDS)[number];
export const TASK_REF_KIND_LABELS: Record<TaskRefKind, string> = { note: "ノート", task: "タスク", file: "ファイル", url: "URL", chat: "チャット" };

/**
 * 参考資料（フォルダの外のものへのつながり）。target は種類ごとに、note: ノートのフォルダからの相対・task: 番号（ほかのプロジェクトは
 * 「プロジェクト ID:番号」。書き方は refs.ts）・file: プロジェクトの本体のフォルダからの相対・url: URL・chat: チャットの ID
 */
export interface TaskRef {
  id: number;
  kind: TaskRefKind;
  target: string;
  /** なぜ参考か（なければ null） */
  memo: string | null;
}

/** 1 件の画面の参考資料（先がもうないかと、ほかのプロジェクトのタスクの名前を、読むたびにコアが添える。控えには書かない） */
export interface TaskRefView extends TaskRef {
  /** 先が見つからない（ノート・ファイル・ほかのプロジェクトのタスク。その場で調べる。ほかはいつも false で、同じプロジェクトのタスク・チャットは画面が一覧から引く） */
  missing: boolean;
  /** ほかのプロジェクトのタスクの、番号で引いた名前（画面がそのプロジェクトの一覧を読まずに出すため。ほかの種類・同じプロジェクトのタスク・見つからなければ null） */
  task_name: string | null;
}

/** 一覧の 1 行のタスク */
export interface TaskSummary {
  number: number;
  /** フォルダの名前の番号より後ろ */
  name: string;
  /** タスクの置き場（ノートのフォルダの「タスク/」）の中のフォルダの名前（見つからなければ最後に分かった名前） */
  folder: string;
  /** フォルダが見つからない（名前を変えた・動かした・ゴミ箱へ入れたあと、控えでも見つけられない） */
  folder_missing: boolean;
  state: TaskState;
  state_changed_at: string;
  /** 取消の理由（取消でなくても、最後に書いた理由を残す。次に取消にするときの下書き。書かれていなければ null） */
  cancel_reason: string | null;
  /**
   * 進みに数えるもの（steps.ts の progressKindOf。レビュー中はその側のまだ終えていないレビューの観点・仕様レビュー修正中は修正の記録の対象の指摘（修正済みか見送り / 全部）・
   * ほかはいまのリスト）の数。仕様作成・仕様レビュー確認・仕様レビュー修正済み・設計の 2 つ・実装待ちは数えず 0
   */
  steps_total: number;
  steps_checked: number;
  /** 進みに数えているリスト（いまのリストの種類と番号。リストを数えない状態と、いまのリストに行がなければ null） */
  steps_list: Pick<TaskStepList, "kind" | "number"> | null;
  /** まだ押されていない確かめの数 */
  pending_proposals: number;
  /** 完了したレビューの累計（仕様レビューと実装後レビューを合わせた数） */
  review_completed_count: number;
  /** レビュー中で、その側の回が進行中か（回が始まる前（送信待ちのあいだ・送信待ちから消したあと）と、ほかの状態は false。確認へ移せるのは true のときだけ） */
  review_started: boolean;
  /** レビュー中のとき、中断して戻る先（状態の履歴の最後の行の from。ほかの状態は null） */
  review_back_state: TaskState | null;
  /** 未対応のレビュー指摘の数 */
  open_findings_count: number;
  /** レビュー指摘の全件数 */
  total_findings_count: number;
  /** いまの修正の記録の対象（その修正のあいだに ☑ が付いた直す範囲の指摘。直し終える前に ☑ が外れたものは除く）の数 */
  fix_selected_total: number;
  /** そのうち直し終えた（修正済み・見送り）指摘の数 */
  fix_selected_done: number;
  /** 直す範囲（いまの大グループの直すボタンが直す側）の未対応の指摘の数（確認の状態で 0 なら「指摘なし」のバッジ） */
  fix_scope_open_count: number;
  /** 作業を頼まれたチャット（青の状態の作業を頼まれたチャット。青でない状態と、まだ決まっていなければ null） */
  worker_chat_id: number | null;
  /** ロック（作業を頼まれたチャットかその子孫が作業中のあいだ、人もほかのチャットの AI も状態を移せない。ロックしていなければ null） */
  lock: TaskLock | null;
  /** 片付けの知らせ（AI が完了・取消にしたあと、人が片付ける・閉じる・状態を移すまで。出ていなければ null。closing.ts） */
  closing: TaskClosing | null;
}

/** タスク候補の状態（open = タスク候補にある。完了・取消にしても .md は動かさない） */
export const CANDIDATE_STATES = ["open", "done", "cancelled"] as const;
export type CandidateState = (typeof CANDIDATE_STATES)[number];
export const CANDIDATE_STATE_LABELS: Record<CandidateState, string> = { open: "タスク候補", done: "完了", cancelled: "取消" };

/** タスク候補の記録の中身（added = 入れた・moved = 名前か見出しを変えた。path・from・to はそのときのタスク候補のフォルダからの相対パス） */
export type CandidateEventDetail = { kind: "added"; path: string } | { kind: "moved"; from: string; to: string };

/** タスク候補の記録（Kickoff の操作（「＋」・ノートの一覧・AI のツールなど）で入れた・変えたときだけ。外（Finder・エディタ・AI のファイルの書き込み）で置いた・変えたものは残らない） */
export interface CandidateEvent {
  id: number;
  actor: Actor;
  created_at: string;
  detail: CandidateEventDetail;
}

/** タスク候補（タスク候補のフォルダの中の 1 つの .md） */
export interface CandidateItem {
  /** タスク候補のフォルダからの相対パス */
  path: string;
  /** ファイル名から .md を除いたもの */
  name: string;
  /** 見出し（入っている中のフォルダのタスク候補のフォルダからの相対。直下の未整理は null） */
  heading: string | null;
  state: CandidateState;
  /** 完了・取消にした時刻（タスク候補にあるなら null） */
  state_changed_at: string | null;
  cancel_reason: string | null;
  pending_proposals: number;
  /** 入れたのは人か AI か（null = Kickoff の操作で入れていない。外でファイルを置いたなど） */
  added_by: Actor | null;
  /** 記録（古い順） */
  events: CandidateEvent[];
}

/** 取り込むときにつなぐチャット（名前がその番号で始まる、同じプロジェクトのチャット。アーカイブしたものも。ほかのタスクに直につないだものは除く） */
export interface PendingChat {
  id: number;
  /** いまの名前（取り込むと、番号と頭の印を外した名前に変わる） */
  title: string;
  archived: boolean;
}

/** 控えがあるのに読めないわけ（unreadable = 壊れた・形が違う / too_new = 新しい Kickoff が書いた） */
export const BACKUP_PROBLEMS = ["unreadable", "too_new"] as const;
export type BackupProblem = (typeof BACKUP_PROBLEMS)[number];

/** 取り込み待ちの行に出す、控えを読めないわけ */
export const BACKUP_PROBLEM_LABELS: Record<BackupProblem, string> = {
  unreadable: "控えを読めません",
  too_new: "控えが新しい Kickoff の形です",
};

/** 取り込み待ち（タスクの置き場にあるのに DB にない、番号付きのフォルダ） */
export interface PendingFolder {
  folder: string;
  number: number;
  /** 名前の頭の印を外した名前 */
  name: string;
  /** 名前の頭の印から読んだ状態（印がなければ null = 仕様作成で取り込む） */
  mark: TaskState | null;
  /** 控え（読めたときだけ。控えのとおりに戻せる。ステップの数は一覧の行と同じく、いまの回の進みに数えるリスト） */
  backup: { state: TaskState; steps_total: number; steps_checked: number } | null;
  /** 控えがあるのに読めないわけ（読めない・新しすぎる。ない・読めたときは null。どちらも名前の印の状態で取り込み、控えの中身は消さない） */
  backup_problem: BackupProblem | null;
  /** 同じ番号のタスクがもうある（取り込めない。DB に記録したフォルダが正） */
  duplicate: boolean;
  /** 取り込むときにつなぐチャット（取り込めないものは空） */
  chats: PendingChat[];
}

/** 取り込み待ちのフォルダを取り込む（タスクの置き場の中のフォルダの名前。書いた順に取り込む） */
export interface TaskImportBody {
  folders: string[];
}

/** 取り込んだ結果（取り込んだタスクの番号と、取り込めなかったフォルダとその理由） */
export interface TaskImportResult {
  imported: number[];
  failed: { folder: string; error: string }[];
  /** 読めない控えを、別の名前で残したもの（folder は取り込んだあとのフォルダの名前・file は残した名前） */
  kept_backups: { folder: string; file: string }[];
}

/** ツールパネルの一覧（GET /api/projects/:projectId/tasks） */
export interface TaskBoard {
  /** ノートのフォルダに「タスク/」があるか */
  exists: boolean;
  tasks: TaskSummary[];
  candidates: CandidateItem[];
  /** タスク候補の見出し（中のフォルダ。候補のないものも） */
  candidate_headings: string[];
  pending: PendingFolder[];
}

/** 一覧の検索の結果（当たったタスクの番号と、タスク候補の、タスク候補のフォルダからの相対パス） */
/** 全プロジェクトのタスクの 1 行（⌘K。番号の付いたタスクだけで、DB の覚えから作る。名前は最後に分かったフォルダの名前から） */
export interface TaskIndexEntry {
  project_id: number;
  number: number;
  name: string;
  state: TaskState;
}

export interface TaskSearchResult {
  tasks: number[];
  candidates: string[];
}

/** 確かめの種類（AI が出し、人が押すと変わる）。AI_PROPOSAL_KINDS のほか（状態の確かめとステップを変える）は、前に出したものと押した結果の記録を読むためだけに残す（押せない。状態は AI が聞かずに移し、チェックのないステップは聞かずに直すので要らない） */
const PROPOSAL_KINDS = ["confirm_steps", "edit_steps", "done", "cancel", "restore", "relink_chat", "candidate_done", "candidate_cancel"] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
/** AI のツール（propose_task）がいま出せ、人が押せる確かめの種類（つなぎ替えとタスク候補の完了・取消） */
export const AI_PROPOSAL_KINDS = ["relink_chat", "candidate_done", "candidate_cancel"] as const satisfies readonly ProposalKind[];
export type AiProposalKind = (typeof AI_PROPOSAL_KINDS)[number];
/** 確かめの押すボタンの文（［〜にする］） */
export const PROPOSAL_KIND_LABELS: Record<ProposalKind, string> = {
  confirm_steps: "実装待ちにする",
  edit_steps: "ステップを変える",
  done: "完了にする",
  cancel: "取消にする",
  restore: "戻す",
  relink_chat: "つなぎ替える",
  candidate_done: "候補を完了にする",
  candidate_cancel: "候補を取消にする",
};

/** 確かめの中身（種類ごと） */
export type ProposalPayload =
  | { kind: "confirm_steps" }
  | { kind: "edit_steps"; remove: number[]; replace: { id: number; text: string }[] }
  | { kind: "done" }
  | { kind: "cancel"; reason: string }
  | { kind: "restore" }
  | { kind: "relink_chat"; chat_id: number }
  | { kind: "candidate_done" }
  | { kind: "candidate_cancel"; reason: string };

/** 確かめの行方（replaced = 同じタスクの同じ種類の新しい確かめに置き換わった・stale = 状態が変わって合わなくなった） */
export const PROPOSAL_STATUSES = ["pending", "accepted", "rejected", "replaced", "stale"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export interface TaskProposal {
  id: number;
  project_id: number;
  /** タスクの確かめならその番号、タスク候補の確かめなら null */
  task_number: number | null;
  /** タスク候補の確かめなら、タスク候補のフォルダからの相対パス */
  candidate_path: string | null;
  payload: ProposalPayload;
  /** AI が添えた一言（なければ null） */
  note: string | null;
  /** 出したチャット（消したら null） */
  chat_id: number | null;
  status: ProposalStatus;
  created_at: string;
  resolved_at: string | null;
}

/** 記録の中身（種類ごと） */
export type TaskEventDetail =
  | { kind: "created"; from_candidate: string | null }
  | { kind: "imported"; from_backup: boolean }
  | { kind: "state"; from: TaskState; to: TaskState; reason: string | null }
  | { kind: "renamed"; from: string; to: string }
  | { kind: "cancel_reason"; reason: string }
  | { kind: "chat_linked"; chat_id: number; title: string }
  /** moved = ほかのタスクへつなぎ替えた・left_project = チャットをほかのプロジェクトへ移したので外れた */
  | { kind: "chat_unlinked"; chat_id: number; title: string; moved: boolean; left_project: boolean }
  | { kind: "proposal"; proposal_id: number; proposal: ProposalKind; result: "accepted" | "rejected" }
  /** ステップ（text は足した・直したあとの文・消した文・チェックしたステップの文） */
  | { kind: "step_added"; text: string }
  | { kind: "step_edited"; text: string }
  | { kind: "step_removed"; text: string }
  | { kind: "step_checked"; text: string; checked: boolean }
  /** 完了条件の印を付けた（付け替えた。text は印を付けたステップの文） */
  | { kind: "step_goal"; text: string }
  | { kind: "steps_reordered" }
  /** レビューの観点の ☐ を丸ごと書き直した（count は書いたあとの観点の数。☑ は残す） */
  | { kind: "review_steps_written"; count: number }
  /** レビューの観点を足した・直した・消した・チェックした（text は足した・直したあとの文・消した文・チェックした観点の文） */
  | { kind: "viewpoint"; change: "added" | "edited" | "removed" | "checked" | "unchecked"; text: string }
  /** レビュー指摘の追加（review_side がない古い記録は実装後レビュー）・状態変更・直しを始めるときに選んだ数・☑ とチップと答え・まとめた ☑ */
  | { kind: "finding_added"; title: string; review_side?: ReviewSide | null; review_number: number | null }
  | { kind: "finding_status"; title: string; from: FindingStatus; to: FindingStatus; note: string | null }
  | { kind: "fix_targets_selected"; count: number }
  /** レビュー指摘の ☑ を付けた・外した、チップを付け替えた、答えた（answer は答えの文。ほかは null）・直す範囲の ☑ をまとめて付けた・外した */
  | { kind: "finding_edit"; title: string; change: "checked" | "unchecked" | "needs_human" | "ai_ok" | "answered"; answer: string | null }
  | { kind: "findings_checked"; count: number; checked: boolean }
  /** GitHub の PR・Issue 紐づけの追加・解除 */
  | { kind: "github_link_added"; repo: string; link_kind: TaskGitHubLinkKind; number: number; url: string }
  | { kind: "github_link_removed"; repo: string; link_kind: TaskGitHubLinkKind; number: number; url: string }
  /**
   * 参考資料（ref_kind・target は TaskRef と同じ。title はそのときのタスク・チャットの名前で、ほかの種類と見つからなかったときは null。
   * project はほかのプロジェクトのタスクのときの、そのときのプロジェクトの名前で、ほかは null）
   */
  | { kind: "ref_added"; ref_kind: TaskRefKind; target: string; title: string | null; project: string | null }
  | { kind: "ref_memo"; ref_kind: TaskRefKind; target: string; title: string | null; project: string | null; memo: string | null }
  | { kind: "ref_removed"; ref_kind: TaskRefKind; target: string; title: string | null; project: string | null }
  /** タスク候補にあったときの記録（タスク化したとき、タスク候補の記録を元の人と時刻のまま写したもの。中身は CandidateEventDetail と同じ） */
  | { kind: "candidate_added"; path: string }
  | { kind: "candidate_moved"; from: string; to: string };

/** 記録（タスクごとの、変わったことの履歴） */
export interface TaskEvent {
  id: number;
  actor: Actor;
  created_at: string;
  detail: TaskEventDetail;
}

/** 1 件の画面（GET /api/projects/:projectId/tasks/:number） */
export interface TaskDetail {
  task: TaskSummary;
  /** AI の番なのに作業していないあいだの、待っている理由（ロック中・待ちがなければ null） */
  stall: TaskStall | null;
  /** ステップのリスト（実装 N・修正 N。作った順。いまのリストは並びの最後とは限らず、最後に使い始めたもの（currentStepList）） */
  step_lists: TaskStepList[];
  steps: TaskStep[];
  /** レビューの記録（両側。始めた順） */
  reviews: TaskReview[];
  /** レビューの観点（レビューごとに並びの順） */
  viewpoints: TaskReviewViewpoint[];
  /** レビュー指摘（ID の順。各指摘に報告・修正・見送り・再指摘の経緯を持つ） */
  findings: TaskReviewFinding[];
  /** いまの修正の記録の対象の指摘の ID（記録がなければ空。欄ごとの修正の進み（findingHome.ts の sideCountsOf）に使う） */
  fix_target_ids: number[];
  /** 紐づけた GitHub の PR・Issue */
  github_links: TaskGitHubLink[];
  refs: TaskRefView[];
  /** タスクのチャット（直につないだもの・その子孫・フォルダの中のファイルのノートのチャット。アーカイブしたものも） */
  chats: Chat[];
  /** まだ押されていない確かめと、済んだ確かめ（新しい順） */
  proposals: TaskProposal[];
  /** 記録（古い順） */
  events: TaskEvent[];
  /** 実装した作業場所の解決結果（未記録の過去タスクは直結チャット等からの補完） */
  impl_workplace: ImplWorkplaceResolution;
}

/** 名前・タイトルの長さの上限（コアの本文の形と画面の欄で同じ） */
export const TASK_NAME_MAX = 200;
/** ステップの文・取消の理由・メモの長さの上限 */
export const TASK_TEXT_MAX = 4000;
/** 参考資料の先（パス・URL など）の長さの上限 */
export const TASK_REF_TARGET_MAX = 2000;
/** 一覧を探す文の長さの上限（画面は超えた分を送らない） */
export const TASK_SEARCH_MAX = 200;

/** タスクを作る（name か、タスク候補 from_candidate のどちらか） */
export type NewTaskBody = { name: string; from_candidate?: never } | { from_candidate: string; name?: never };

/**
 * 人が状態を移す道（移し方。状態を移す PATCH の via）: menu = 状態のメニュー・drag = 一覧のドラッグ・notice = 「次にやること」の枠と片付けの知らせのボタン・
 * undo = 元に戻すボタン（［完了にしない］・レビューを中断して戻すなど）・start = 頼むボタン（いまあるチャットへの［実行する］［続ける］。
 * 新しいチャット・レビュー・指摘の修正で頼むルートも start として扱う）。コアはこれで、AI の番（青）の状態へ入れるかを決める
 */
export const TASK_MOVE_VIAS = ["menu", "drag", "notice", "undo", "start"] as const;
export type TaskMoveVia = (typeof TASK_MOVE_VIAS)[number];

/** タスクを変える（書いた項目だけ。state はどの状態へも移せ、移し方 via が要る。取消には cancel_reason（省ける）） */
export interface TaskPatch {
  state?: TaskState;
  /** 状態を移す道（state を書くときは要る。省けば 400。state がなければ読まない） */
  via?: TaskMoveVia;
  cancel_reason?: string;
  name?: string;
  /** 頼んだチャットの作業場所（実行する・続けるで頼んだとき。実装の作業場所として記録する） */
  impl_workplace?: TaskWorkplace;
}

/**
 * ステップを足す。足すリストは after のステップのリスト（list_id も渡すなら同じリスト）、なければ list_id、どちらもなければいまのリスト（リストがなければ「実装 1」を作る）。
 * 場所は after の後ろ（null ならリストの先頭）。省けば、そのリストの完了条件の行の上（印の行がなければいちばん下）。
 * goal なら完了条件の行として、いちばん下に足す（前の行の印は外れる）。list_kind は after・list_id の代わりで、最後に使った実装のリストに足す
 * （なければ作る。いまのリストが修正のリストでも替えない）
 */
export interface NewStepBody {
  text: string;
  after?: number | null;
  list_id?: number;
  goal?: boolean;
  list_kind?: "impl";
}

/** ステップを変える（goal はその行へ完了条件の印を付け替える。並びは変えない） */
export interface StepPatch {
  text?: string;
  checked?: boolean;
  goal?: true;
}

export interface NewRefBody {
  kind: TaskRefKind;
  target: string;
  memo?: string | null;
}

/** チャットを直につなぐ（同じプロジェクトのチャットだけ。ほかのタスクにつながっていれば relink を付けたときだけつなぎ替える） */
export interface LinkChatBody {
  chat_id: number;
  relink?: boolean;
}

/**
 * 新しいチャットで頼む（1 件の画面の頼むボタン。new_worktree_branch があれば、new_worktree_base の元からそのブランチのワークツリーを作り、そこで動かす。
 * worktree_path があれば、いまあるそのワークツリーで動かす（レビューを実行したワークツリーで。どちらもなければ本体）
 */
export interface NewTaskChatBody {
  text: string;
  /** 押したボタンの頼み方（いまの状態にそのボタンがなければ断る。移す先はボタンで決まる） */
  kind: TaskPromptKind;
  new_worktree_branch?: string;
  /** そのブランチの元（new_worktree_branch と一緒に。省けば、ブランチがあれば取り出し、なければ本体のいまのブランチから作る） */
  new_worktree_base?: WorktreeBase | null;
  worktree_path?: string;
  /** 新しいチャットの AI（省略時はプロジェクトの既定） */
  provider?: ProviderId;
  /** 新しいチャットへ渡す設定（モデル・推論の深さ・ファストモード・ultracode と規模。権限モードは含めない） */
  options?: TaskChatOptionsPatch;
}

/** ブランチの名前の案を聞く入力（1 プッシュ時は provider のみ、［∨］で詳細指定時は model / effort / instruction / 接頭辞設定も渡す） */
export interface TaskBranchNameBody {
  provider: ProviderId;
  /** 指定モデル ID（省略時は 1 プッシュ軽量既定、null は AI 既定モデルに任せる） */
  model?: string | null;
  /** 指定推論の深さ（省略時は 1 プッシュ既定、null は指定しない） */
  effort?: EffortLevel | null;
  /** 左端で選択中の接頭辞（「なし」= null、省略時はプロジェクト保存値） */
  prefix?: TaskBranchPrefixChoice;
  /** AI が接頭辞を提案・変更してよいか（省略時はプロジェクト保存値） */
  ai_can_edit_prefix?: boolean;
  /** 補足指示（今回の提案のみに使う） */
  instruction?: string;
}

/** AI が考えたブランチの名前の案（枝名全体と左端接頭辞・右欄入力値をそろえて返す） */
export interface TaskBranchNameResult {
  branch: string;
  prefix: TaskBranchPrefixChoice;
  suffix: string;
}

/** 確認の状態から、いまあるチャットで直すボタンの修正を始める入力（直すのは直す範囲の ☑ の付いた指摘） */
export interface FixTaskChatBody {
  chat_id: number;
  text: string;
  /** 押した直すボタンの頼み方（いまの状態の直すボタンでなければ断る） */
  kind: TaskPromptKind;
  /** 頼むチャットへ反映する設定（モデル・推論の深さ・ファストモード・ultracode と規模。権限モードは含めない） */
  options?: TaskChatOptionsPatch;
}

/** タスク詳細の各入口で選べるチャット設定（権限モードは含めない） */
export type TaskChatOptionsPatch = Pick<ChatOptionsPatch, "model" | "effort" | "fast_mode" | "ultracode" | "workflow_size">;

/** いまあるチャットで直すボタンの修正を始めた結果 */
export interface FixTaskChatResult {
  result: TellResult["result"];
  chat: Chat;
  detail: TaskDetail;
}

/** いまあるチャットに、直すボタンと実装後レビューのほかの頼むボタン（仕様レビュー開始・再レビュー・実行する・［続ける］）で頼む入力と結果（形は直すボタンと同じ） */
export type StartTaskChatBody = FixTaskChatBody;
export type StartTaskChatResult = FixTaskChatResult;

/** 既存チャットへレビュー依頼を送る入力 */
export interface ReviewTaskChatBody {
  chat_id: number;
  text: string;
  options?: TaskChatOptionsPatch;
}

/** 既存チャットへレビュー依頼を送った結果 */
export interface ReviewTaskChatResult {
  result: SendResult["result"];
  chat: Chat;
  detail: TaskDetail;
}

/** 新しいチャットで頼んだ結果（作ったチャットと、つないだあとの 1 件） */
export interface NewTaskChatResult {
  chat: Chat;
  detail: TaskDetail;
}
