// タスクの AI のツールの確かめ（propose_task）。AI を待たせずに DB に残し、押すのは人（タスクの画面とチャットのカード）。結果には確かめの印（proposalMark）を書く。
// いまの状態で押せないもの・中身の足りないもの・確かめの要らないもの（確定前のステップ・まだつながっていないチャット）は、出す前に理由と次にすることを返す
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { proposalApplies, stepsConfirmed } from "@shared/tasks/flow";
import { TASK_TOOLS } from "@shared/tasks/tools";
import { CANDIDATE_STATE_LABELS, PROPOSAL_KIND_LABELS, type AiProposalKind, type CandidateItem, type ProposalPayload } from "@shared/tasks/types";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { proposalText } from "./aiText";
import { approveTaskWrite, need, OTHER_PROJECT_LINK, otherProjectName, taskRef, toolTarget, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";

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
  confirm_steps: "ステップを確定して実装待ちにできるのは仕様作成のタスクだけ",
  edit_steps: "確定したステップを変えられるのは実装待ち・実装中のタスクだけ",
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
  const ref = (t: TaskRow) => taskRef(t, otherProjectName(self, project));
  switch (kind) {
    case "confirm_steps":
      if (row && d.service.tasks.runStepCount(row.id) === 0)
        throw new Error(`${ref(row)}のいまの回の実行のリストにはステップがまだありません。先に edit_task の add_step でステップを書いてから出してください（最後の行が完了条件）`);
      return { kind };
    case "edit_steps": {
      if (row && !stepsConfirmed(row)) throw new Error(`${ref(row)}のステップは確定前なので、確かめは要りません。edit_task の edit_step・remove_step で直してください`);
      const remove = input.remove ?? [];
      const replace = (input.replace ?? []).map((r) => ({ id: r.id, text: r.text.trim() }));
      if (remove.length === 0 && replace.length === 0) throw new Error("kind: edit_steps には remove か replace が要ります");
      if (replace.some((r) => !r.text)) throw new Error("replace の text が空です（消すなら remove に入れてください）");
      if (replace.some((r) => remove.includes(r.id))) throw new Error("同じステップを remove と replace の両方に入れないでください");
      // 確かめで変えるのはいまの回の実行のリストだけ（レビューのリストは edit_task で聞かずに直す）
      const inRunList = (id: number) => {
        const step = row && d.service.tasks.steps.get(row.id, id);
        return step && step.round === row.round && step.kind === "run";
      };
      const missing = [...remove, ...replace.map((r) => r.id)].filter((id) => row && !inRunList(id));
      if (row && missing.length > 0) throw new Error(`${ref(row)}のいまの回の実行のリストにステップ ID ${missing.join("・")} はありません（read_task で ID を確かめてください。レビューのリストは edit_task で直せます）`);
      return { kind, remove, replace };
    }
    case "cancel":
    case "candidate_cancel":
      return { kind, reason: need(input.reason, "reason", kind).trim() };
    case "relink_chat": {
      if (self.project_id !== project.id) throw new Error(OTHER_PROJECT_LINK);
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
