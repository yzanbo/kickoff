// タスクの片付け（つないだチャットのアーカイブ・使っているワークツリーとブランチを消す）の形と文。何が残っているか（計画）・選んだもの・結果と、
// 1 件の画面の知らせに要る様子。コアの手順（tasks/core/closing）と画面の選び（tasks/ui/closing）が同じものを使う。
// 片付けられるものを足すときは、ClosingItem と ClosingPick に kind を足す
import type { TaskState } from "@shared/chat/chatTask";
import type { RunningTerminal } from "@shared/workplaceMove/types";
import type { WorktreeLoss } from "@shared/worktrees/loss";
import type { TaskLock } from "./lock";
import type { TaskDetail } from "./types";

/** 名前を出すチャット */
export interface ClosingChat {
  id: number;
  name: string;
}

/** 片付けられるもの */
export type ClosingItem = {
  kind: "worktree";
  path: string;
  /** 取り出しているブランチ（ブランチから外れていれば null） */
  branch: string | null;
  /** git worktree lock が付いているか（付いていれば、消すほうを選べない） */
  locked: boolean;
  /** ここを使うチャットが作業中か（つないだものも、ほかのものも。作業中なら、消すほうを選べない） */
  working: boolean;
  /** ここを使うチャット（つないだものも、ほかのものも。画面が、作業中が変わったときに計画を取り直すため） */
  users: number[];
  loss: WorktreeLoss;
  /** このタスクにつないでいない、同じワークツリーを使うチャット（project = ほかのプロジェクトのタスクなら、その名前） */
  others: { tasks: { number: number; name: string; project: string | null }[]; chats: number; waiting: number };
  /** 一緒に消せるもの（なければ空） */
  extras: { compose_names: string[]; db_connections: { id: number; name: string }[]; terminals: RunningTerminal[] };
};

/** 何が残っているか */
export interface ClosingPlan {
  /** アーカイブできるチャットの数 */
  chats: number;
  /** そのうち固定しているもの */
  pinned: number;
  /** 作業中のつないだチャット（アーカイブしたものも） */
  working: ClosingChat[];
  /** 再開を待っているつないだチャットの数（アーカイブしたものも） */
  waiting: number;
  items: ClosingItem[];
}

/** 選んだもの（残すものは送らない）。branch と seen は、画面に見せたもの（変わっていたら、消さずに出し直す） */
export type ClosingPick = {
  kind: "worktree";
  path: string;
  branch: string | null;
  delete_branch: boolean;
  seen: WorktreeLoss;
  down_volumes: boolean;
  drop_db_connections: boolean;
  close_terminals: boolean;
};

/** ワークツリーの呼び名（ブランチ。外れていればフォルダの名前） */
export const worktreeNameOf = (w: Pick<ClosingItem, "branch" | "path">): string => w.branch ?? w.path.slice(w.path.lastIndexOf("/") + 1);

/** 片付けたあとの状態にできるもの */
export const CLOSING_STATES = ["done", "cancelled"] as const satisfies readonly TaskState[];

export interface ClosingBody {
  /** 片付けたあとの状態（null = いまのまま。AI が移したあとの知らせの［片付ける］） */
  to: (typeof CLOSING_STATES)[number] | null;
  cancel_reason?: string | null;
  archive_chats: boolean;
  picks: ClosingPick[];
  /** 頼んだウィンドウ（裏で続ける後片付けの失敗を知らせる） */
  window_id: string | null;
}

/** できなかったこと（worktree = 消せなかった・move_chat = 本体へ戻したが会話を引き継げなかった・archive = しまえなかった・state = 状態を移せなかった） */
export interface ClosingFailure {
  kind: "worktree" | "move_chat" | "archive" | "state";
  /** 何が（ワークツリーのブランチかフォルダの名前・チャットの名前・移す先の状態の名前） */
  name: string;
  reason: string;
}

/** 片付けの結果 */
export interface ClosingResult {
  removed: { name: string; branch_deleted: boolean }[];
  /** 取り消した再開の件数 */
  dropped: number;
  archived: number;
  /** 作業中なので残したチャットの名前（決まりどおりなので、失敗には入れない） */
  kept_chats: string[];
  failures: ClosingFailure[];
}

export type ClosingOutcome =
  /** 全部済んだ（kept_chats = 作業中なので残したチャットの名前。取消のときだけ残りうる） */
  | { kind: "finished"; task: TaskDetail; kept_chats: string[] }
  /** 何も変えていない（見せたあとで変わっていた）。新しい計画で出し直す */
  | { kind: "changed"; plan: ClosingPlan; reason: string }
  /** 一部か全部ができなかった（取消のほかでは、作業中のチャットを残したときも） */
  | { kind: "partial"; task: TaskDetail; result: ClosingResult };

/** 要約に載せる片付けの知らせ（出さなければ null。Git を呼ばずに分かるものだけ。一覧はタスクの数だけ作るため） */
export interface TaskClosing {
  /** ［完了にしない］で戻す先（履歴から分からなければ null = ボタンを出さない） */
  back: TaskState | null;
  /** 戻す先が青で、移した AI のチャットかその子孫が作業中なら、その様子（ほかは null で、いつでも戻せる） */
  back_lock: TaskLock | null;
  /** 作業中のつないだチャット（アーカイブしたものも） */
  working: ClosingChat[];
  /** 再開を待っているつないだチャットの数 */
  waiting: number;
  /** 片付けている途中か */
  running: boolean;
  /** 前回の結果（できなかったことか、取り消した再開があるとき。次に片付けるか、状態が変わるまで） */
  last: ClosingResult | null;
}

/** 片付けている間に、そのタスクを変える操作を断る文 */
export const CLOSING_RUNNING_NOTE = "このタスクを片付けています。終わってから行ってください";

/** つないだチャットが作業中のあいだの断り（画面の知らせにも出す） */
export const closingWaitNote = (to: ClosingBody["to"]): string => (to === "done" ? "AI の作業が終わると、完了にできます" : "片付けは、AI の作業が終わると選べます");

/** 片付けの知らせが出ていないときの［片付ける］の断り（ほかの画面で閉じた・状態を移したあとに押した） */
export const CLOSING_NOT_SHOWN = "片付けの知らせは出ていません";
