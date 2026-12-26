// タスクの AI のツールの変えるもの（edit_candidate・create_task・edit_task・check_step・link_chat）。どれも聞かずに使わせ、人か AI かは "ai" で残す。
// edit_task は種類ごとに分けて渡す（ステップ aiTaskSteps.ts・参考資料 aiTaskRefs.ts・観点と回 aiTaskReviews.ts・指摘 aiTaskFindings.ts・GitHub aiTaskGitHub.ts・完了待ち aiTaskWaits.ts・状態 aiTaskState.ts）。
// AI に許す範囲（チェックの付いたステップ・観点は変えない（stepListModel.ts・reviewRoundModel.ts）・状態はどこへでも聞かずに移せる（flow.ts）・つなぐのは呼んだチャットだけ）は先に確かめ、
// 合わないものは人に頼むよう案内する。ロック中は、作業を頼まれたチャットとその子孫の外の AI の状態の移しと作業の書き込み（workerModel.ts）を断る。
// 作ったタスクには呼んだチャットをつなぐ（ほかのタスクにつながっていれば、つなぎ替えの確かめを出す。子チャットは親と同じタスクなので、つながない）。
// タスクを消す・ほかのチャットをつなぐ・タスク候補を完了・取消にするのは入れない
import { CHILD_CHAT_LINK_NOTE, type TaskState } from "@shared/chat/chatTask";
import { errorMessage } from "@shared/foundation/errors";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { specFilePath, taskNameOf } from "@shared/tasks/names";
import { TASK_TOOLS, type TaskEditKind } from "@shared/tasks/tools";
import type { TaskRefKind } from "@shared/tasks/types";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { approveTaskWrite, need, OTHER_PROJECT_LINK, otherProjectName, taskRef, writeTarget, type TaskToolDeps } from "./aiTaskBase";
import { runCandidateTool, type CandidateToolInput } from "./aiTaskCandidates";
import { runFindingTool } from "./aiTaskFindings";
import { runGitHubLinkTool } from "./aiTaskGitHub";
import { runRefTool } from "./aiTaskRefs";
import { chatReviewWorkplace, createReviewTools, type ViewpointToolInput } from "./aiTaskReviews";
import { runTaskStateTool } from "./aiTaskState";
import { checkStepTool, runStepTool } from "./aiTaskSteps";
import { runWaitTool, type WaitToolInput } from "./aiTaskWaits";
import { proposalText } from "./aiText";
import type { TaskRow } from "./db/tasks";
import { aiLockRefusal } from "./lockModel";
import { editWriteOf, isWorkWrite } from "./workerModel";

type Turn = Pick<AiTurn, "chatId" | "ask" | "workdir">;
type ProjectRef = string | number;

/** edit_task の引数（承認カードにそのまま見せるので、型の別名にして Record に渡せるようにする） */
type EditTaskInput = {
  kind: TaskEditKind;
  number: number;
  project?: ProjectRef;
  text?: string;
  step_id?: number;
  after?: number | null;
  goal?: boolean;
  ref_kind?: TaskRefKind;
  target?: string;
  ref_project?: ProjectRef;
  memo?: string;
  ref_id?: number;
  url?: string;
  github_link_id?: number;
  name?: string;
  reason?: string;
  state?: TaskState;
} & Partial<Omit<WaitToolInput, "kind">> &
  Partial<Omit<Parameters<typeof runFindingTool>[4], "kind">> &
  Partial<Omit<ViewpointToolInput, "kind">>;

export function createTaskWrites(d: TaskToolDeps) {
  const reviews = createReviewTools(d);
  /** ロック中なら、作業を頼まれたチャットとその子孫の外の AI（ほかのプロジェクトのチャットも）を断る（タスクは読み直す） */
  const refuseLocked = (project: Project, number: number, chatId: number): void => {
    const row = d.service.require(project, number);
    const lock = d.service.locks.lockOf(row);
    if (lock !== null && !d.service.locks.underWorker(row, chatId)) throw new Error(aiLockRefusal(lock));
  };
  /**
   * 作ったタスクに呼んだチャットをつなぐ（チャットで頼んで作ったタスクは、そのチャットで続けて扱うことが多いため）。どこにもつながっていなければ
   * 聞かずにつなぎ、ほかのタスクにつながっていれば（ファイルのチャットも）つなぎ替えの確かめ（relink_chat）を出す。
   * ほかのプロジェクトのタスクにはつながない（共通のチャットから作ったとき）。子チャットは、つなぎ替えの確かめも出さない（作業の途中で見つけた
   * 別の課題を子チャットでタスクにしても、親のタスクが変わらないように）。結果の文に足す 1 文を返す
   */
  const linkCreated = async (self: Chat, project: Project, row: TaskRow): Promise<string> => {
    if (self.project_id !== project.id) return "このチャットはほかのプロジェクトのチャットなので、このタスクにはつないでいません。";
    if (self.parent_chat_id !== null) return "子チャットなので、このチャットはつないでいません（親と同じタスクのまま）。";
    const now = d.chats.linkOf(self);
    if (!now) {
      // タスクはもう作ったので、つなげなくても（ほかのタスクの依頼の予約がある）断らずに知らせる
      try {
        d.chats.link(project, row.number, self.id, "ai", false);
      } catch (err) {
        return `このチャットは、このタスクにつないでいません（${errorMessage(err)}）。`;
      }
      return "このチャットをこのタスクにつなぎました。";
    }
    const proposal = await d.proposals.propose(project, { number: row.number, candidate_path: null, payload: { kind: "relink_chat", chat_id: self.id }, note: null, chat_id: self.id });
    return `このチャットは${taskRef(now.task)}につながっているので、${proposalText(proposal)}を出しました（押すのは利用者です。待たずに作業を続けてください）。`;
  };

  return {
    /** タスク候補を足す・動かす・ゴミ箱へ入れる（ノートの操作の道なので、ノートのチャット・状態・確かめが付いていく） */
    candidates: (input: CandidateToolInput, turn: Turn): Promise<string> => runCandidateTool(d, input, turn),

    /** タスクを作る（名前かタスク候補から。番号付きのフォルダを作って仕様作成に） */
    async create(input: { project?: ProjectRef; name?: string; from_candidate?: string }, turn: Turn): Promise<string> {
      const { self, project } = writeTarget(d, turn, input.project);
      const name = input.name?.trim() || null;
      const from = input.from_candidate?.trim() || null;
      if ((name === null) === (from === null)) throw new Error("name か from_candidate のどちらか 1 つを渡してください");
      if (from !== null && (await d.service.candidateItem(project, from)).state !== "open") throw new Error(`タスク候補「${from}」は完了・取消なので、タスク化できません（戻すのは利用者）`);
      await approveTaskWrite(d, turn, self, project, TASK_TOOLS.create, input, from !== null ? `タスク候補「${from}」をタスク化する` : `タスク「${name}」を作る`);
      const row = await d.structure.create(project, from !== null ? { from_candidate: from } : { name: name! }, "ai");
      const made = `${taskRef(row, otherProjectName(self, project))}を作りました（仕様作成。フォルダ: \`${d.service.folderPathOf(project, row.folder)}\`。仕様書は中の「${specFilePath(taskNameOf(row.folder))}」）。番号と名前を利用者に伝えてください。`;
      return made + (await linkCreated(self, project, row));
    },

    /** タスクを変える（ステップ・レビューの観点と回・レビュー指摘・参考資料・GitHub の紐づけ・完了待ち・名前・取消の理由・状態を移す） */
    async edit(input: EditTaskInput, turn: Turn): Promise<string> {
      const { self, project } = writeTarget(d, turn, input.project);
      const row = d.service.require(project, input.number);
      const label = taskRef(row, otherProjectName(self, project));
      // 状態を移すのと、いまの状態の作業の書き込みは、ロック中なら作業を頼まれたチャットとその子孫の外の AI を断る（承認を聞く前と、聞いているあいだにロックがかかったとき）
      const work = isWorkWrite(row.state, editWriteOf(input.kind, input.finding_status));
      const guarded = work || input.kind === "state";
      if (guarded) refuseLocked(project, row.number, turn.chatId);
      let approved = false;
      const approve = async (what: string) => {
        await approveTaskWrite(d, turn, self, project, TASK_TOOLS.edit, input, `${label}の${what}`);
        if (guarded) refuseLocked(project, row.number, turn.chatId);
        approved = true;
      };
      const run = async (): Promise<string> => {
        switch (input.kind) {
          case "add_step":
          case "set_goal":
          case "edit_step":
          case "remove_step":
            return runStepTool(d, project, row, label, { ...input, kind: input.kind }, approve);
          case "write_viewpoints":
          case "add_viewpoint":
          case "edit_viewpoint":
          case "remove_viewpoint":
          case "new_review":
            return reviews.edit(project, row, label, self, { ...input, kind: input.kind }, approve);
          case "add_finding":
          case "update_finding":
          case "answer_finding":
          case "select_findings":
            return runFindingTool(d, project, row, label, { ...input, kind: input.kind }, approve, chatReviewWorkplace(self, project));
          case "add_ref":
          case "remove_ref":
            return runRefTool(d, { project, row, label, self, turn }, { ...input, kind: input.kind }, approve);
          case "add_github":
          case "remove_github":
            return runGitHubLinkTool(d, project, row, label, { kind: input.kind, url: input.url, github_link_id: input.github_link_id }, approve);
          case "add_waits":
          case "remove_waits":
            return runWaitTool(d, project, row, label, { kind: input.kind, waits: input.waits, wait_numbers: input.wait_numbers }, approve);
          case "rename": {
            const name = need(input.name, "name", input.kind);
            await approve(`名前を「${name}」に変える`);
            const renamed = await d.structure.rename(project, row.number, name, "ai");
            return `${label}の名前を「${taskNameOf(renamed.folder)}」に変えました（フォルダ: \`${d.service.folderPathOf(project, renamed.folder)}\`）。`;
          }
          case "cancel_reason": {
            const reason = need(input.reason, "reason", input.kind);
            await approve("取消の理由を直す");
            await d.edits.setCancelReason(project, row.number, reason, "ai");
            return `${label}の取消の理由を直しました。`;
          }
          case "state":
            return runTaskStateTool(d, project, row, label, self, turn.chatId, input.state, input.reason, approve);
        }
      };
      const result = await run();
      // 書けた作業の書き込みは、作業を頼まれたチャットを決める・入れ替える（承認のあとに書くので、承認まで進んで書けたものだけ）。
      // ステップ作成の状態の作業の書き込み（ステップ）は、作業の終わりの通知に添えるよう覚える（ほかの状態は turnNotes が覚えない）
      if (work && approved) {
        d.edits.claimWorker(project, row.number, turn.chatId);
        d.turnNotes.wroteSteps(turn.chatId, project.id, row.number, row.state);
      }
      return result;
    },

    /**
     * ステップ（step_id）かレビューの観点（viewpoint_id）のチェックを入れる・外す（チェックの付いたものは外さない。作業しているリストに全部入ったら、
     * 次へ移すよう案内する）
     */
    async check(input: { number: number; step_id?: number; viewpoint_id?: number; checked?: boolean; project?: ProjectRef }, turn: Turn): Promise<string> {
      const { self, project } = writeTarget(d, turn, input.project);
      const row = d.service.require(project, input.number);
      const label = taskRef(row, otherProjectName(self, project));
      const checked = input.checked ?? true;
      if ((input.step_id === undefined) === (input.viewpoint_id === undefined)) throw new Error("step_id か viewpoint_id のどちらか 1 つを渡してください");
      // チェックは、いまの状態の作業ならロック中の外の AI を断り、書けたら作業を頼まれたチャットを決める（edit と同じ）
      const work = isWorkWrite(row.state, input.viewpoint_id !== undefined ? "check_viewpoint" : "check_step");
      if (work) refuseLocked(project, row.number, turn.chatId);
      let approved = false;
      const approve = async (what: string) => {
        await approveTaskWrite(d, turn, self, project, TASK_TOOLS.check, input, `${label}の${what}`);
        if (work) refuseLocked(project, row.number, turn.chatId);
        approved = true;
      };
      const settle = (text: string): string => {
        if (work && approved) d.edits.claimWorker(project, row.number, turn.chatId);
        return text;
      };
      if (input.viewpoint_id !== undefined) return settle(await reviews.check(project, row, label, self, input.viewpoint_id, checked, approve));
      return settle(await checkStepTool(d, project, row, label, need(input.step_id, "step_id", "check_step"), checked, approve));
    },

    /**
     * 呼んだチャットをつなぐ・外す（つなぐのはどこにもつながっていないときだけ。ほかのタスクにつながっていればつなぎ替えの確かめを案内する）。
     * 子チャットは親と同じタスクなので、つなぐ・外すはコアが断る（つなぐほうは、つなぎ替えの確かめを案内しないよう先に断る）
     */
    async link(input: { number: number; action?: "link" | "unlink"; project?: ProjectRef }, turn: Turn): Promise<string> {
      const { self, project } = writeTarget(d, turn, input.project);
      const row = d.service.require(project, input.number);
      if (self.project_id !== project.id) throw new Error(OTHER_PROJECT_LINK);
      if (input.action === "unlink") {
        await d.chats.unlinkCleared(project, row.number, self.id, "ai");
        return `このチャットを${taskRef(row)}から外しました。`;
      }
      const now = d.chats.linkOf(self);
      if (now?.task.id === row.id) return `このチャットは、もう${taskRef(row)}につながっています。`;
      if (self.parent_chat_id !== null) throw new Error(CHILD_CHAT_LINK_NOTE);
      if (now) throw new Error(`このチャットは${taskRef(now.task)}につながっています。つなぎ替えるなら、propose_task の relink_chat で確かめを出してください（押すのは利用者）`);
      await d.chats.linkCleared(project, row.number, self.id, "ai", false);
      return `このチャットを${taskRef(row)}につなぎました。`;
    },
  };
}
