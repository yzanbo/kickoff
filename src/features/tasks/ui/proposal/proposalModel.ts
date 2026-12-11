// 確かめのカードの計算（問い・種類ごとの中身・押せるか・押したあとの文・残っているワークツリー・チャットのつなぎの行）。
// チャットの行（propose_task・link_chat）・1 件の画面・タスク候補の行で同じものを使う
import { TASK_STATE_LABELS, type ChatTask, type TaskState } from "@shared/chat/chatTask";
import { restoreTarget } from "@shared/tasks/flow";
import { candidateItemName } from "@shared/tasks/names";
import { stepsIn } from "@shared/tasks/steps";
import { PROPOSAL_KIND_LABELS, type CandidateItem, type TaskDetail, type TaskProposal, type TaskStep, type TaskSummary } from "@shared/tasks/types";
import { NEED_STEPS } from "@/features/tasks/ui/taskStateModel";

/** タスク候補の呼び名（「タスク候補「名前」」。project はほかのプロジェクトの確かめのときのプロジェクトの名前で、前に「kickoff の」を付ける） */
export const candidateTargetName = (path: string, project: string | null = null): string => `${project ? `${project} の` : ""}タスク候補「${candidateItemName(path)}」`;

/** 確かめの問い（「完了にしますか？」。タスク候補は名前を入れる（project は candidateTargetName）。戻す先はいまの状態から） */
export function proposalQuestion(p: TaskProposal, task: Pick<TaskSummary, "state"> | null, project: string | null = null): string {
  const candidate = p.candidate_path === null ? "" : `${candidateTargetName(p.candidate_path, project)}を`;
  switch (p.payload.kind) {
    case "confirm_steps":
      return "ステップを確定して実行待ちにしますか？";
    case "edit_steps":
      return "確定したステップを変えますか？";
    case "done":
      return "完了にしますか？";
    case "cancel":
      return "取消にしますか？";
    case "restore": {
      const to = task ? restoreTarget(task.state) : null;
      return to ? `${TASK_STATE_LABELS[to]}に戻しますか？` : "戻しますか？";
    }
    case "relink_chat":
      return "チャットをつなぎ替えますか？";
    case "candidate_done":
      return `${candidate}完了にしますか？`;
    case "candidate_cancel":
      return `${candidate}取消にしますか？`;
  }
}

/** 取消の理由の下書き（AI が書いた理由。取消でない確かめは空） */
export const reasonDraftOf = (p: TaskProposal): string => (p.payload.kind === "cancel" || p.payload.kind === "candidate_cancel" ? p.payload.reason : "");

/** 取消の理由の欄を出すか */
export const asksReason = (p: TaskProposal): boolean => p.payload.kind === "cancel" || p.payload.kind === "candidate_cancel";

/** 「つないだチャットもアーカイブする」と［ワークツリーを消す…］を添えるか（完了・取消にする確かめ） */
export const closesTask = (p: TaskProposal): boolean => p.payload.kind === "done" || p.payload.kind === "cancel";

/** 実行待ちにする・完了の確かめで見せるステップ（いまの回の実行のリスト。押せるかもこの数で決める） */
export const currentRunSteps = (detail: Pick<TaskDetail, "task" | "steps">): TaskStep[] => stepsIn(detail.steps, detail.task.round, "run");

/**
 * 押せない理由（押せれば null）: 済んだ確かめ・取消の理由が空・ステップのない「実行待ちにする」。
 * ステップの数は 1 件の画面が届いてから数える（届く前は数えず、押せばコアが確かめる）
 */
export function acceptBlock(p: TaskProposal, input: { reason: string; steps: number | null }): string | null {
  if (p.status !== "pending") return "済んでいます";
  if (asksReason(p) && input.reason.trim() === "") return "取消の理由を書いてください";
  if (p.payload.kind === "confirm_steps" && input.steps === 0) return NEED_STEPS;
  return null;
}

/** 押したあとの文（押した・しない・置き換わった・合わなくなった。どの確かめかが分かるよう、押すボタンの文を入れる） */
export function proposalResultText(p: TaskProposal): string {
  const label = PROPOSAL_KIND_LABELS[p.payload.kind];
  switch (p.status) {
    case "pending":
      return `「${label}」はまだ押されていません`;
    case "accepted":
      return `［${label}］を押しました`;
    case "rejected":
      return `「${label}」は［しない］で閉じました`;
    case "replaced":
      return `「${label}」は新しい確かめに置き換わりました`;
    case "stale":
      return `済んでいます（状態が変わって「${label}」は押せなくなりました）`;
  }
}

/** ステップの書き換えの中身（消す・書き換えるステップのいまの文。もうないステップは null） */
export function editStepLines(p: TaskProposal, steps: readonly TaskStep[]): { remove: { id: number; text: string | null }[]; replace: { id: number; before: string | null; after: string }[] } {
  if (p.payload.kind !== "edit_steps") return { remove: [], replace: [] };
  const textOf = (id: number) => steps.find((s) => s.id === id)?.text ?? null;
  return {
    remove: p.payload.remove.map((id) => ({ id, text: textOf(id) })),
    replace: p.payload.replace.map((r) => ({ id: r.id, before: textOf(r.id), after: r.text })),
  };
}

/** 戻す確かめの、いまの状態と戻す先（戻せない状態なら null） */
export function restoreMove(task: Pick<TaskSummary, "state">): { from: TaskState; to: TaskState } | null {
  const to = restoreTarget(task.state);
  return to ? { from: task.state, to } : null;
}

/** 1 件の画面に出す、まだ押されていない確かめ（新しい順） */
export const pendingProposalsOf = (detail: Pick<TaskDetail, "proposals">): TaskProposal[] => detail.proposals.filter((p) => p.status === "pending");

/** タスク候補に押されていない確かめのある候補があるか（あるときだけ、まだ押されていない確かめを読む） */
export const candidateHasPending = (items: readonly Pick<CandidateItem, "pending_proposals">[]): boolean => items.some((i) => i.pending_proposals > 0);

/** まだ押されていない確かめを、タスク候補（パス）ごとに分ける（タスクの確かめは除く。並びはそのまま） */
export function proposalsByCandidate(list: readonly TaskProposal[]): Map<string, TaskProposal[]> {
  const byPath = new Map<string, TaskProposal[]>();
  for (const p of list) if (p.candidate_path !== null && p.status === "pending") byPath.set(p.candidate_path, [...(byPath.get(p.candidate_path) ?? []), p]);
  return byPath;
}

/** 届いた確かめを 1 件の画面に入れる（押したあと、知らせを待たずにカードを消す。なければそのまま） */
export function withProposal(detail: TaskDetail, p: TaskProposal): TaskDetail {
  if (!detail.proposals.some((x) => x.id === p.id)) return detail;
  return { ...detail, proposals: detail.proposals.map((x) => (x.id === p.id ? p : x)) };
}

/** link_chat の行の中身（つないだ・外した番号と、いまのつながり）。number がなければ null */
export interface LinkRowView {
  action: "link" | "unlink";
  number: number;
  /** つないだ行で、いまもそのタスクにつながっていて外せる（ファイルのチャットは外せない） */
  canUnlink: boolean;
  /** つないだ行で、いまはほかのタスクにつながっていればその番号（つながっていなければ null） */
  movedTo: number | null;
  /** つないだ行で、いまはどこにもつながっていない */
  gone: boolean;
}

export function linkRowOf(input: Record<string, unknown>, now: Pick<ChatTask, "number" | "link"> | null): LinkRowView | null {
  const number = input.number;
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1) return null;
  if (input.action === "unlink") return { action: "unlink", number, canUnlink: false, movedTo: null, gone: false };
  const here = now?.number === number;
  return { action: "link", number, canUnlink: here && now?.link !== "file", movedTo: now && !here ? now.number : null, gone: now === null };
}
