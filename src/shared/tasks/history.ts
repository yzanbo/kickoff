// タスクの記録（変わったことの履歴）の形。表 task_events の kind と detail（JSON）にそのまま入る
import type { TaskState } from "@shared/chat/chatTask";
import type { Actor } from "@shared/foundation/actors";
import type { ClosingResult } from "./closing";
import type { TaskGitHubLinkKind } from "./githubLinks";
import type { FindingStatus, ReviewSide } from "./reviews";
import type { DroppedWait, ProposalKind, TaskRefKind } from "./types";

/** 記録の中身（種類ごと） */
export type TaskEventDetail =
  | { kind: "created"; from_candidate: string | null }
  | { kind: "imported"; from_backup: boolean }
  | { kind: "state"; from: TaskState; to: TaskState; reason: string | null }
  | { kind: "renamed"; from: string; to: string }
  | { kind: "cancel_reason"; reason: string }
  /**
   * 片付け（to = どの片付けか。中身があるときと、同じ回の前の片付けに残りがあり、それを片付けたか残すと決めて終えたときだけ書く）。result はこの形のまま保存して読み返すので、ClosingResult の項目は
   * 消さず・意味を変えず、足した項目は前の記録にはないものとして読む
   */
  | { kind: "closing"; to: "done" | "cancelled"; result: ClosingResult }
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
  /** 完了待ちを付けた・外した（相手の番号と、そのときの名前。見つからなければ null）・控えにあったのに入れなかった */
  | { kind: "waits_added"; waits: { number: number; name: string | null }[] }
  | { kind: "waits_removed"; waits: { number: number; name: string | null }[] }
  | { kind: "waits_dropped"; waits: DroppedWait[] }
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

/**
 * いまの回の片付けの結果（古い順）: 最後に完了確認（取消なら取消）へ入ってからの、その行き先のもの。始まりの記録がなければ（控えから取り込んだタスクなど）空。
 * 完了の片付けの記録は状態を移したあとに書かれるので、「完了へ移した記録まで」では選ばない
 */
export function closingResultsOf(events: readonly TaskEvent[], to: "done" | "cancelled"): ClosingResult[] {
  const start = events.findLastIndex(({ detail: d }) => d.kind === "state" && d.to === (to === "done" ? "done_checking" : "cancelled"));
  return start < 0 ? [] : events.slice(start).flatMap(({ detail: d }) => (d.kind === "closing" && d.to === to ? [d.result] : []));
}
