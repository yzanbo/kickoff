// 確かめのカードの計算（押せるか・問い・押したあとの文・チャットのつなぎの行）。チャットの行（propose_task・link_chat）・1 件の画面・
// タスク候補の行で同じものを使う。押せるのは、いま AI が出せる種類（つなぎ替え・タスク候補の完了・取消）だけで、なくした種類
// （状態の確かめ・ステップを変える）は前に出したものの記録を読むだけ（コアも押されたら何も変えずに「済んでいます」と断る）
import type { ChatTask } from "@shared/chat/chatTask";
import { candidateItemName } from "@shared/tasks/names";
import { AI_PROPOSAL_KINDS, PROPOSAL_KIND_LABELS, type AiProposalKind, type CandidateItem, type ProposalPayload, type TaskDetail, type TaskProposal } from "@shared/tasks/types";

/** いま AI が出せる種類の確かめの中身 */
type CurrentPayload = Extract<ProposalPayload, { kind: AiProposalKind }>;

/** 押せるカードを出す確かめ（isPressable） */
export type PressableProposal = Omit<TaskProposal, "payload"> & { payload: CurrentPayload };

const isCurrentKind = (payload: ProposalPayload): payload is CurrentPayload => AI_PROPOSAL_KINDS.some((k) => k === payload.kind);

/** 押せるカードを出すか（まだ押されていない、いま AI が出せる種類のもの。なくした種類はまだ押されていなくても結果の 1 行にする） */
export const isPressable = (p: TaskProposal): p is PressableProposal => p.status === "pending" && isCurrentKind(p.payload);

/** タスク候補の呼び名（「タスク候補「名前」」。project はほかのプロジェクトの確かめのときのプロジェクトの名前で、前に「kickoff の」を付ける） */
export const candidateTargetName = (path: string, project: string | null = null): string => `${project ? `${project} の` : ""}タスク候補「${candidateItemName(path)}」`;

/** 確かめの問い（「チャットをつなぎ替えますか？」。タスク候補は名前を入れる（project は candidateTargetName）） */
export function proposalQuestion(p: PressableProposal, project: string | null = null): string {
  const candidate = p.candidate_path === null ? "" : `${candidateTargetName(p.candidate_path, project)}を`;
  switch (p.payload.kind) {
    case "relink_chat":
      return "チャットをつなぎ替えますか？";
    case "candidate_done":
      return `${candidate}完了にしますか？`;
    case "candidate_cancel":
      return `${candidate}取消にしますか？`;
  }
}

/** 取消の理由の下書き（AI が書いた理由。タスク候補の取消でなければ空） */
export const reasonDraftOf = (p: PressableProposal): string => (p.payload.kind === "candidate_cancel" ? p.payload.reason : "");

/** 取消の理由の欄を出すか（タスク候補の取消） */
export const asksReason = (p: PressableProposal): boolean => p.payload.kind === "candidate_cancel";

/** 押せない理由（押せれば null）: 済んだ確かめ・取消の理由が空 */
export function acceptBlock(p: PressableProposal, input: { reason: string }): string | null {
  if (p.status !== "pending") return "済んでいます";
  if (asksReason(p) && input.reason.trim() === "") return "取消の理由を書いてください";
  return null;
}

/** 押したあとの文（押した・しない・置き換わった・合わなくなった・なくした種類。どの確かめかが分かるよう、押すボタンの文を入れる） */
export function proposalResultText(p: TaskProposal): string {
  const label = PROPOSAL_KIND_LABELS[p.payload.kind];
  // なくした種類は、状態が変わったからではなく種類ごとなくしたので押せない（移行で済みにしたもの・その前に合わなくなったものも同じ）
  if (!isCurrentKind(p.payload) && (p.status === "pending" || p.status === "stale")) return `済んでいます（「${label}」の確かめはなくなりました）`;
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
  /** つないだ行で、いまもそのタスクに直につながっていて外せる（ファイルのチャットと、親から引き継いだ子チャットは外せない） */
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
  return { action: "link", number, canUnlink: here && now?.link === "direct", movedTo: now && !here ? now.number : null, gone: now === null };
}
