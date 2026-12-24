// タスクの片付け（つないだチャットのアーカイブか削除・使っているワークツリーとブランチを消す）の形と文。何が残っているか（計画）・選んだもの・結果と、
// 1 件の画面の知らせに要る様子。コアの手順（tasks/core/closing）と画面の選び（tasks/ui/closing）が同じものを使う。
// 片付けられるものを足すときは、ClosingItem と ClosingPick に kind を足す
import type { ChatCleanupAction } from "@shared/chat/chatCleanup";
import type { TaskState } from "@shared/chat/chatTask";
import type { FolderState } from "@shared/foundation/workplace";
import type { RunningTerminal } from "@shared/workplaceMove/types";
import type { WorktreeLoss } from "@shared/worktrees/loss";
import type { RemoteBranchTarget, RemoteDeleteRequest, RemoteVerdict } from "@shared/worktrees/remoteBranch";
import type { TaskLock } from "./lock";
import type { TaskDetail } from "./types";

/** 名前を出すチャット */
export interface ClosingChat {
  id: number;
  name: string;
}

/**
 * 記録した先と、いまの先の違い。added = 記録した先の子孫で、記録した先がまだ取り込まれていない（続きの作業）。
 * other = 履歴が分かれているか、記録した先がもう取り込まれている（同じ名前で始めた別の作業かもしれない）。unknown = 記録か先を読めない
 */
export type BranchDrift = "same" | "added" | "other" | "unknown";

/** ほかのタスクの呼び名（project = ほかのプロジェクトのタスクなら、その名前） */
export interface OtherTask {
  number: number;
  name: string;
  project: string | null;
}

/** ワークツリー（つないだチャットが使っているものと、このタスクで使ったブランチを取り出しているもの） */
export interface WorktreeItem {
  kind: "worktree";
  path: string;
  /** 取り出しているブランチ（ブランチから外れていれば null） */
  branch: string | null;
  /** フォルダの様子（present でなければ、片付けるのは git の記録だけ。いまあるフォルダには触らない） */
  folder: FolderState;
  /** フォルダのあるディスクが見えなければ、その名前（外れているだけかもしれないので、消すほうを選べない） */
  missing_volume: string | null;
  /** つないだチャットはもう使っていないか（ブランチの記録から見つけたもの） */
  used_before: boolean;
  /** ブランチの記録との違い（いま使っているものは same） */
  drift: BranchDrift;
  /** このブランチの記録がある、ほかの終わっていないタスク（チャットがいま使っているタスクは others に入る） */
  also_in: OtherTask[];
  /** git worktree lock が付いているか（付いていれば、消すほうを選べない） */
  locked: boolean;
  /** ここを使うチャットが作業中か（つないだものも、ほかのものも。作業中なら、消すほうを選べない） */
  working: boolean;
  /** ここを使うチャット（つないだものも、ほかのものも。画面が、作業中が変わったときに計画を取り直すため） */
  users: number[];
  loss: WorktreeLoss;
  /** このブランチを元に移る予約をしたチャットの名前（なければ null。あれば、ブランチは消せない） */
  moving_from: string | null;
  /** このタスクにつないでいない、同じワークツリーを使うチャット */
  others: { tasks: OtherTask[]; chats: number; waiting: number };
  /** 一緒に消せるもの（なければ空） */
  extras: { compose_names: string[]; db_connections: { id: number; name: string }[]; terminals: RunningTerminal[] };
}

/** ワークツリーがなくなり、手元に残っているブランチ */
export interface BranchItem {
  kind: "branch";
  branch: string;
  loss: WorktreeLoss;
  /** WorktreeItem の moving_from と同じ */
  moving_from: string | null;
  drift: BranchDrift;
  also_in: OtherTask[];
}

/** 手元にはもうないブランチ。GitHub に聞くまで（RemoteCheckResult）、残っているかは分からない */
export interface RemoteBranchItem extends RemoteBranchTarget {
  kind: "remote_branch";
  also_in: OtherTask[];
}

/** 片付けられるもの */
export type ClosingItem = WorktreeItem | BranchItem | RemoteBranchItem;

/** GitHub 側のブランチを確かめた答え（計画とは別に聞く。GitHub を待たずに、手元のものを選べるように） */
export interface RemoteCheckResult {
  /** 確かめたもの（closingKey） */
  key: string;
  /** 確かめた相手（リモートがなければ null） */
  target: RemoteBranchTarget | null;
  verdict: RemoteVerdict;
  /** 名前の違う追いかけ先（「origin/develop」。なければ null） */
  crossed: string | null;
  /** マージ済みの PR の最後のコミットのうち、手元で読めるもの（GitHub 側がもうなくても入る） */
  merged_heads: string[];
}

/** 失うコミットを数えるときに、GitHub の答えから除いたもの。計画の取り直しと片付けの本文に同じものを載せる（違うと、押すたびに数が食い違って出し直しになる） */
export interface CountedWith {
  /** 一緒に消すか、もう消えているリモートのブランチ（「origin/feat」） */
  remotes: string[];
  /** マージ済みの PR の最後のコミット */
  merged: string[];
}

/** 何が残っているか */
export interface ClosingPlan {
  /** 片付けられるチャットの数（アーカイブしていないもの。子孫も 1 件ずつ数える） */
  chats: number;
  /** そのうち固定しているもの */
  pinned: number;
  /** 作業中のつないだチャット（アーカイブしたものも） */
  working: ClosingChat[];
  /** 再開を待っているつないだチャットの数（アーカイブしたものも） */
  waiting: number;
  items: ClosingItem[];
}

/** 消すワークツリー。branch・folder・seen は、画面に見せたもの（変わっていたら、消さずに出し直す） */
export interface WorktreePick {
  kind: "worktree";
  path: string;
  branch: string | null;
  folder: FolderState;
  delete_branch: boolean;
  /** 同じ名前の GitHub 側のブランチも裏で消す頼み（delete_branch のときだけ。消さないなら null） */
  delete_remote: RemoteDeleteRequest | null;
  seen: WorktreeLoss;
  down_volumes: boolean;
  drop_db_connections: boolean;
  close_terminals: boolean;
}

/** 消すブランチ（seen は、画面に見せたもの） */
export interface BranchPick {
  kind: "branch";
  branch: string;
  delete_remote: RemoteDeleteRequest | null;
  seen: WorktreeLoss;
}

/** GitHub 側だけに残ったブランチを消す */
export interface RemoteBranchPick {
  kind: "remote_branch";
  request: RemoteDeleteRequest;
}

/** 選んだもの（残すものは送らない） */
export type ClosingPick = WorktreePick | BranchPick | RemoteBranchPick;

/** 片付けられるものを見分ける鍵（画面の選びの覚えと、押したあとの確かめで同じ） */
export const closingKey = (item: Pick<WorktreeItem, "kind" | "path"> | Pick<BranchItem, "kind" | "branch"> | Pick<RemoteBranchItem, "kind" | "remote" | "branch">): string => {
  if (item.kind === "worktree") return `worktree:${item.path}`;
  return item.kind === "branch" ? `branch:${item.branch}` : `remote:${item.remote}/${item.branch}`;
};

/** ワークツリーの呼び名（ブランチ。外れていればフォルダの名前） */
export const worktreeNameOf = (w: Pick<WorktreeItem, "branch" | "path">): string => w.branch ?? w.path.slice(w.path.lastIndexOf("/") + 1);

/** 片付けたあとの状態にできるもの */
export const CLOSING_STATES = ["done", "cancelled"] as const satisfies readonly TaskState[];

export interface ClosingBody {
  /** 片付けたあとの状態（null = いまのまま。AI が移したあとの知らせの［片付ける］） */
  to: (typeof CLOSING_STATES)[number] | null;
  cancel_reason?: string | null;
  /** つないだチャットの扱い（選ぶのはアーカイブしていないもの。削除なら、その下のアーカイブ済みの子孫も一緒にゴミ箱へ入る） */
  chat_action: ChatCleanupAction;
  picks: ClosingPick[];
  /** seen を数えたときに除いたもの（GitHub の答えが届いていなければ、どちらも空） */
  counted: CountedWith;
  /** 頼んだウィンドウ（裏で続ける後片付けの失敗を知らせる） */
  window_id: string | null;
}

/** できなかったこと（worktree・branch = 消せなかった・trash_copy = 消えたが、ゴミ箱の控えなど、そのあとの手順ができなかった・remote_branch = 消し始められなかった（裏で失敗したものは、後片付けの知らせに出る）・move_chat = 本体へ戻したが会話を引き継げなかった・archive = アーカイブできなかった・trash_chat = チャットを削除できなかった・state = 状態を移せなかった） */
export interface ClosingFailure {
  kind: ClosingItem["kind"] | "trash_copy" | "move_chat" | "archive" | "trash_chat" | "state";
  /** 何が（ワークツリーのブランチかフォルダの名前・チャットの名前・移す先の状態の名前） */
  name: string;
  reason: string;
}

/**
 * やり直しても変わらない注意か（消えたあとの控え・本体へ移したチャットの会話）。失敗があると完了へ移らないので、押し直した回の結果には入らない。
 * 最後の結果だけを見ると消えてしまうので、前の回の分も残して見せる
 */
export const isLastingFailure = ({ kind }: Pick<ClosingFailure, "kind">): boolean => kind === "trash_copy" || kind === "move_chat";

/** 片付けの結果（タスクの記録にもこの形のまま残す。TaskEventDetail の closing） */
export interface ClosingResult {
  removed: { kind: "worktree" | "branch"; name: string; branch_deleted: boolean }[];
  /** 裏で消し始めた GitHub 側のブランチ（済んだかは、後片付けの知らせに出る） */
  remotes_started: string[];
  /** 取り消した再開の件数 */
  dropped: number;
  /** アーカイブしたチャットの数（一緒にアーカイブした子孫は数えない） */
  archived: number;
  /** ゴミ箱に入れたチャットの数（数え方は archived と同じ）。削除を選べなかったころの記録にはない */
  trashed?: number;
  /** 作業中なので残したチャットの名前（決まりどおりなので、失敗には入れない） */
  kept_chats: string[];
  failures: ClosingFailure[];
}

/** 結果に中身があるか（何も消さず・チャットをアーカイブも削除もせず・取り消さず、できなかったこともなければ偽） */
export const hasClosingContent = (r: ClosingResult): boolean =>
  r.dropped > 0 || r.archived > 0 || (r.trashed ?? 0) > 0 || [r.removed, r.remotes_started, r.kept_chats, r.failures].some((list) => list.length > 0);

/** 完了待ちが終わったタスク（待っていた側） */
export interface EndedWait {
  number: number;
  name: string;
}

export type ClosingOutcome =
  /** 全部済んだ（kept_chats = 作業中なので残したチャットの名前。取消のときだけ残りうる・ended_waits = この完了で待ちが終わったほかのタスク） */
  | { kind: "finished"; task: TaskDetail; kept_chats: string[]; ended_waits: EndedWait[] }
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
