// 確かめ（AI が出し、人が押すと変わるもの）。AI を待たせずに DB に残し、まだ押されていないものは同じタスク・候補の同じ種類で 1 つ。
// 押した・しないは記録に残し、次に送るときの AI への指示で伝わる（別の知らせは送らない）。合わなくなったものは押せない（「済んでいます」）
import type { Project } from "@shared/projects/types";
import type { ProposalAnswer } from "@shared/tasks/contract";
import { proposalApplies, RESTORE_STATE, type ProposalTarget } from "@shared/tasks/flow";
import type { ProposalPayload, TaskProposal } from "@shared/tasks/types";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { StoredProposal } from "./db/records";
import type { TaskRow } from "./db/tasks";
import type { TaskEdits } from "./edits";
import { publicProposal, type TaskService } from "./service";

/** 確かめを押したときに要る、ほかの機能の力（チャットのつなぎ替え・つないだチャットのアーカイブ） */
export interface ProposalHooks {
  /** つなぎ替える（proposalId = 押した確かめ） */
  relinkChat(project: Project, task: TaskRow, chatId: number, proposalId: number): Promise<void>;
  /** つなぎ替えがまだ合うか（チャットが同じプロジェクトにあり、まだそのタスクにつながっていない） */
  relinkApplies(project: Project, task: TaskRow, chatId: number): boolean;
  archiveChats(project: Project, task: TaskRow): Promise<void>;
}

/** AI が出す確かめ（タスクかタスク候補のどちらか） */
export interface ProposeInput {
  number: number | null;
  candidate_path: string | null;
  payload: ProposalPayload;
  note: string | null;
  chat_id: number | null;
}

export type TaskProposals = ReturnType<typeof createTaskProposals>;

export function createTaskProposals(s: TaskService, edits: TaskEdits, hooks: ProposalHooks) {
  const targetOf = (p: Pick<StoredProposal, "project_id" | "task_id" | "candidate_path">): ProposalTarget & { row: TaskRow | null } => {
    const row = p.task_id !== null ? (s.tasks.byId(p.task_id) ?? null) : null;
    return { row, task: row, candidate: p.candidate_path !== null ? { state: s.candidates.get(p.project_id, p.candidate_path)?.state ?? "open" } : null };
  };
  /** まだ押されていない確かめ（ない・ほかのプロジェクトのものは 404、済んだものは 409） */
  const pendingOf = (project: Project, id: number): StoredProposal => {
    const p = s.records.proposals.get(id);
    if (!p || p.project_id !== project.id) throw new NotFound("確かめが見つかりません");
    if (p.status !== "pending") throw new Conflict("済んでいます");
    return p;
  };

  return {
    /** 1 つの確かめ（済んだものも。ないものは 404） */
    get(id: number): TaskProposal {
      const p = s.records.proposals.get(id);
      if (!p) throw new NotFound("確かめが見つかりません");
      return publicProposal(p);
    },

    /** プロジェクトのまだ押されていない確かめ（古い順） */
    pending: (project: Project): TaskProposal[] => s.records.proposals.pending({ projectId: project.id }).map(publicProposal),

    /** 出す（いまの状態で押せないものは断る。同じ種類のまだ押されていないものは置き換わる） */
    async propose(project: Project, input: ProposeInput): Promise<TaskProposal> {
      const row = input.number !== null ? s.require(project, input.number) : null;
      if (input.candidate_path !== null) await s.candidateItem(project, input.candidate_path);
      const target = targetOf({ project_id: project.id, task_id: row?.id ?? null, candidate_path: input.candidate_path });
      if (!proposalApplies(input.payload, target)) throw new Invalid("いまの状態では出せない確かめです");
      const p = s.records.proposals.add({ project_id: project.id, task_id: row?.id ?? null, candidate_path: input.candidate_path, payload: input.payload, note: input.note, chat_id: input.chat_id });
      s.changed(project, row?.number ?? null);
      return publicProposal(p);
    },

    /** 押す（取消は理由が要る。archive_chats なら完了・取消のあと、つないだチャットもアーカイブする） */
    async accept(project: Project, id: number, answer: ProposalAnswer): Promise<TaskProposal> {
      const p = pendingOf(project, id);
      const { row, ...target } = targetOf(p);
      const gone = p.candidate_path !== null && (await s.candidateItem(project, p.candidate_path).then(() => false, () => true));
      // つなぎ替えは、人が先につないだ・チャットを移した・消したときも合わない
      const relinked = p.payload.kind === "relink_chat" && row !== null && !hooks.relinkApplies(project, row, p.payload.chat_id);
      if (gone || relinked || !proposalApplies(p.payload, target)) {
        s.records.proposals.resolve(id, "stale");
        s.changed(project, row?.number ?? null);
        throw new Conflict("済んでいます");
      }
      const opts = { except: id };
      const payload = p.payload;
      if (row) {
        switch (payload.kind) {
          case "confirm_steps":
            await edits.setState(project, row.number, "impl_waiting", "user", opts);
            break;
          case "edit_steps":
            await edits.steps.applyEdit(project, row.number, payload.remove, payload.replace, "user");
            break;
          case "done":
            await edits.setState(project, row.number, "done", "user", opts);
            break;
          case "cancel":
            await edits.setState(project, row.number, "cancelled", "user", { ...opts, reason: answer.cancel_reason ?? payload.reason });
            break;
          case "restore":
            await edits.setState(project, row.number, RESTORE_STATE, "user", opts);
            break;
          case "relink_chat":
            await hooks.relinkChat(project, row, payload.chat_id, id);
            break;
        }
        if ((payload.kind === "done" || payload.kind === "cancel") && answer.archive_chats) await hooks.archiveChats(project, s.require(project, row.number));
      } else if (p.candidate_path !== null) {
        if (payload.kind === "candidate_done") await edits.candidates.setState(project, p.candidate_path, "done", opts);
        if (payload.kind === "candidate_cancel") await edits.candidates.setState(project, p.candidate_path, "cancelled", { ...opts, reason: answer.cancel_reason ?? payload.reason });
      }
      s.records.proposals.resolve(id, "accepted");
      if (row) s.records.events.add(row.id, "user", { kind: "proposal", proposal_id: id, proposal: payload.kind, result: "accepted" });
      s.changed(project, row?.number ?? null);
      return publicProposal(s.records.proposals.get(id)!);
    },

    /** ［しない］で閉じる（記録に残す） */
    reject(project: Project, id: number): TaskProposal {
      const p = pendingOf(project, id);
      s.records.proposals.resolve(id, "rejected");
      const row = p.task_id !== null ? s.tasks.byId(p.task_id) : undefined;
      if (row) s.records.events.add(row.id, "user", { kind: "proposal", proposal_id: id, proposal: p.payload.kind, result: "rejected" });
      s.changed(project, row?.number ?? null);
      return publicProposal(s.records.proposals.get(id)!);
    },
  };
}
