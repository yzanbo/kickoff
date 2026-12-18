// タスクの AI のツールの確かめ（propose_task）。AI を待たせずに DB に残し、押すのは人（タスクの画面とチャットのカード）。結果には確かめの印（proposalMark）を書く。
// いまの状態で押せないもの・中身の足りないもの・確かめの要らないもの（チェックのないステップ・まだつながっていないチャット）・出させないもの
// （チェックの付いたステップの書き換え。直すのは人）は、出す前に理由と次にすることを返す
import { CHILD_CHAT_LINK_NOTE, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { proposalApplies } from "@shared/tasks/flow";
import { TASK_TOOLS } from "@shared/tasks/tools";
import { CANDIDATE_STATE_LABELS, PROPOSAL_KIND_LABELS, type AiProposalKind, type CandidateItem, type ProposalPayload } from "@shared/tasks/types";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { proposalText } from "./aiText";
import { approveTaskWrite, need, OTHER_PROJECT_LINK, otherProjectName, taskRef, toolTarget, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";
import { aiStepBlock } from "./stepListModel";

/** propose_task の引数（承認カードにそのまま見せるので、型の別名にして Record に渡せるようにする） */
type ProposeTaskInput = {
  kind: AiProposalKind;
  number?: number;
  candidate_path?: string;
  reason?: string;
  remove?: number[];
  replace?: { id: number; text: string }[];
  note?: string;
  project?: string | number;
};

/** いまの状態で出せないときに添える、出せる場合と次にすること */
const WHEN_APPLIES: Record<AiProposalKind, string> = {
  confirm_steps: "実装待ちにする確かめを出せるのは仕様作成のタスクだけ。ほかの状態からは edit_task の state で聞かずに移せる",
  edit_steps: "ステップは edit_task で直す",
  cancel: "取消にできるのは、まだ取消でないタスクだけ。edit_task の state でも聞かずに取消にできる",
  restore: "確かめで戻すのは取消のタスクだけ。ほかの状態からは、頼まれたら edit_task の state で聞かずに戻す",
  relink_chat: "つなぎ替えられるのは同じプロジェクトのタスクだけ",
  candidate_done: "完了にできるのはまだ完了・取消にしていない候補だけ（戻すのは利用者）",
  candidate_cancel: "取消にできるのはまだ完了・取消にしていない候補だけ（戻すのは利用者）",
};

const isCandidateKind = (kind: AiProposalKind): kind is "candidate_done" | "candidate_cancel" => kind === "candidate_done" || kind === "candidate_cancel";

/** 確かめの中身（種類ごとに要る引数を確かめる。確かめの要らないものは、代わりにすることを返す） */
function payloadOf(d: TaskToolDeps, input: ProposeTaskInput, row: TaskRow | null, self: Chat, project: Project): ProposalPayload {
  const kind = input.kind;
  switch (kind) {
    case "confirm_steps":
      return { kind };
    case "edit_steps": {
      // チェックの付いた行は、確かめでも AI からは変えさせない（終えた作業の記録を守るため。直すのは人）。チェックのない行は聞かずに直せるので、確かめは要らない
      const ids = [...(input.remove ?? []), ...(input.replace ?? []).map((r) => r.id)];
      const checked = row ? ids.map((id) => d.service.steps.get(row.id, id)).find((step) => step !== undefined && step.checked_at !== null) : undefined;
      const blocked = checked ? aiStepBlock(checked) : null;
      if (blocked !== null) throw new Error(blocked);
      throw new Error("チェックのないステップは、確かめなしで edit_task の edit_step・remove_step で直してください（チェックの付いたステップは、AI は変えられません）");
    }
    case "cancel":
    case "candidate_cancel":
      return { kind, reason: need(input.reason, "reason", kind).trim() };
    case "relink_chat": {
      if (self.project_id !== project.id) throw new Error(OTHER_PROJECT_LINK);
      // 子チャットは親と同じタスクなので、子チャットだけをつなぎ替える確かめは出さない（押しても済みになる。chats.ts の relinkApplies）
      if (self.parent_chat_id !== null) throw new Error(CHILD_CHAT_LINK_NOTE);
      const now = d.chats.linkOf(self);
      if (!now) throw new Error("このチャットはどのタスクにもつながっていないので、確かめは要りません。link_chat でつないでください");
      if (row && now.task.id === row.id) throw new Error(`このチャットは、もう${taskRef(row)}につながっています`);
      return { kind, chat_id: self.id };
    }
    case "restore":
    case "candidate_done":
      return { kind };
  }
}

/** 確かめを出す（同じ対象・種類のまだ押されていないものは置き換わる） */
export async function proposeTask(d: TaskToolDeps, input: ProposeTaskInput, turn: Pick<AiTurn, "chatId" | "ask">): Promise<string> {
  const { self, project } = toolTarget(d, turn, input.project);
  const candidateKind = isCandidateKind(input.kind);
  const row = candidateKind ? null : d.service.require(project, need(input.number, "number", input.kind));
  const candidatePath = candidateKind ? need(input.candidate_path, "candidate_path", input.kind) : null;
  const candidate: CandidateItem | null = candidatePath === null ? null : await d.service.candidateItem(project, candidatePath);
  const payload = payloadOf(d, input, row, self, project);
  // 共通のチャットからほかのプロジェクトを指したときは、番号・タスク候補の前にプロジェクトの名前を付ける（共通のチャットでは番号だけなら共通のタスク）
  const other = otherProjectName(self, project);
  const target = row ? taskRef(row, other) : `${other === null ? "" : `${other} の`}タスク候補「${candidatePath}」`;
  const label = PROPOSAL_KIND_LABELS[payload.kind];
  if (!proposalApplies(payload, { task: row, candidate })) {
    const state = row ? TASK_STATE_LABELS[row.state] : candidate ? CANDIDATE_STATE_LABELS[candidate.state] : "";
    throw new Error(`${target}はいま${state}なので、「${label}」の確かめは出せません（${WHEN_APPLIES[input.kind]}）`);
  }
  await approveTaskWrite(d, turn, self, project, TASK_TOOLS.propose, input, `${target}に「${label}」の確かめを出す`);
  const replaced = d.service.records.proposals.pending(row ? { taskId: row.id } : { projectId: project.id, candidatePath: candidatePath! }).some((p) => p.payload.kind === payload.kind);
  const proposal = await d.proposals.propose(project, { number: row?.number ?? null, candidate_path: candidatePath, payload, note: input.note?.trim() || null, chat_id: self.id });
  return [
    `${proposalText(proposal, other)}を出しました${replaced ? "（前に出した同じ種類の確かめと置き換えました）" : ""}。`,
    "押すのは利用者です（タスクの画面とこのチャットに出ます）。待たずに作業を続けてください（結果は次に送るときの指示で伝わります）。",
  ].join("");
}
