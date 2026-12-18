// タスクの AI のツールの変えるもの（edit_candidate・create_task・edit_task・check_step・link_chat）。どれも聞かずに使わせ、人か AI かは "ai" で残す。
// AI に許す範囲（チェックの付いたステップは変えない（stepListModel.ts）・状態はどこへでも聞かずに移せる（flow.ts）・つなぐのは呼んだチャットだけ）は先に確かめ、
// 合わないものは人に頼むよう案内する。
// 作ったタスクには呼んだチャットをつなぐ（ほかのタスクにつながっていれば、つなぎ替えの確かめを出す）。
// タスクを消す・ほかのチャットをつなぐ・タスク候補を完了・取消にするのは入れない
import { TASK_STATE_LABELS, taskNumberLabel, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { nextStateOf, stepProgress } from "@shared/tasks/flow";
import { countSteps, currentStepList, reviewStepsIn, stepListName, stepsOfList, type StepKind } from "@shared/tasks/steps";
import { taskNameOf } from "@shared/tasks/names";
import { positiveNumberOf, taskRefTarget } from "@shared/tasks/refs";
import { TASK_TOOLS, type TaskEditKind } from "@shared/tasks/tools";
import { TASK_REF_KIND_LABELS, type TaskRefKind, type TaskStep } from "@shared/tasks/types";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { approveTaskWrite, need, OTHER_PROJECT_LINK, otherProjectName, taskRef, toolTarget, type TaskToolDeps } from "./aiTaskBase";
import { runCandidateTool, type CandidateToolInput } from "./aiTaskCandidates";
import { runFindingTool } from "./aiTaskFindings";
import { runGitHubLinkTool } from "./aiTaskGitHub";
import { runTaskStateTool } from "./aiTaskState";
import { proposalText } from "./aiText";
import type { TaskRow } from "./db/tasks";
import { aiStepBlock } from "./stepListModel";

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
  step_kind?: StepKind;
  goal?: boolean;
  texts?: string[];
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
} & Partial<Omit<Parameters<typeof runFindingTool>[4], "kind">>;

export function createTaskWrites(d: TaskToolDeps) {
  /**
   * 参考資料にするタスク（target = 番号。ref_project = そのプロジェクトで、省けば変えるタスクと同じ。指せるのは呼んだチャットが読めるプロジェクトだけ）。
   * 先の書き方（ほかのプロジェクトなら「プロジェクト ID:番号」）と、結果の文の呼び名（呼んだチャットから見て、ほかのプロジェクトなら番号の前に名前）
   */
  const refTaskOf = (input: EditTaskInput, turn: Turn, self: Chat, project: Project, given: string): { target: string; what: string } => {
    const number = positiveNumberOf(given.trim());
    if (number === null) throw new Error("ref_kind: task の target はタスクの番号だけです（ほかのプロジェクトのタスクは ref_project でプロジェクトを指します）");
    const owner = input.ref_project === undefined ? project : toolTarget(d, turn, input.ref_project).project;
    const t = d.service.tasks.get(owner.id, number);
    if (!t) throw new Error(`タスク ${taskNumberLabel(number, otherProjectName(self, owner))} は見つかりません（list_tasks で番号を確かめてください）`);
    return { target: taskRefTarget(owner.id, t.number, project.id), what: taskRef(t, otherProjectName(self, owner)) };
  };

  /** タスクのステップ（どのリストのものでも。label は taskRef。共通のチャットからほかのプロジェクトを指せば、番号の前にプロジェクトの名前） */
  const stepOf = (row: TaskRow, label: string, stepId: number): TaskStep => {
    const step = d.service.steps.get(row.id, stepId);
    if (!step) throw new Error(`${label}にステップ ID ${stepId} はありません（read_task で ID を確かめてください）`);
    return step;
  };
  /** ステップの入っているところの呼び名（かぎかっこ付きの「実装 2」「直し 1」・レビューの観点） */
  const placeOf = (row: TaskRow, step: TaskStep): string => {
    const list = step.list_id !== null ? d.service.steps.lists.get(row.id, step.list_id) : undefined;
    return list ? `「${stepListName(list)}」` : "レビューの観点";
  };

  /**
   * 作ったタスクに呼んだチャットをつなぐ（チャットで頼んで作ったタスクは、そのチャットで続けて扱うことが多いため）。どこにもつながっていなければ
   * 聞かずにつなぎ、ほかのタスクにつながっていれば（親から引き継いだ・ファイルのチャットも）つなぎ替えの確かめ（relink_chat）を出す。
   * ほかのプロジェクトのタスクにはつながない（共通のチャットから作ったとき）。結果の文に足す 1 文を返す
   */
  const linkCreated = async (self: Chat, project: Project, row: TaskRow): Promise<string> => {
    if (self.project_id !== project.id) return "このチャットはほかのプロジェクトのチャットなので、このタスクにはつないでいません。";
    const now = d.chats.linkOf(self);
    if (!now) {
      d.chats.link(project, row.number, self.id, "ai", false);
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
      const { self, project } = toolTarget(d, turn, input.project);
      const name = input.name?.trim() || null;
      const from = input.from_candidate?.trim() || null;
      if ((name === null) === (from === null)) throw new Error("name か from_candidate のどちらか 1 つを渡してください");
      if (from !== null && (await d.service.candidateItem(project, from)).state !== "open") throw new Error(`タスク候補「${from}」は完了・取消なので、タスク化できません（戻すのは利用者）`);
      await approveTaskWrite(d, turn, self, project, TASK_TOOLS.create, input, from !== null ? `タスク候補「${from}」をタスク化する` : `タスク「${name}」を作る`);
      const row = await d.structure.create(project, from !== null ? { from_candidate: from } : { name: name! }, "ai");
      const made = `${taskRef(row, otherProjectName(self, project))}を作りました（仕様作成。フォルダ: \`${d.service.folderPathOf(project, row.folder)}\`）。番号と名前を利用者に伝えてください。`;
      return made + (await linkCreated(self, project, row));
    },

    /** タスクを変える（ステップ・レビュー指摘・参考資料・GitHub の紐づけ・名前・取消の理由・状態を移す） */
    async edit(input: EditTaskInput, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const row = d.service.require(project, input.number);
      const label = taskRef(row, otherProjectName(self, project));
      const approve = (what: string) => approveTaskWrite(d, turn, self, project, TASK_TOOLS.edit, input, `${label}の${what}`);
      switch (input.kind) {
        case "add_step": {
          const text = need(input.text, "text", input.kind);
          const kind = input.step_kind ?? "run";
          const after = input.after != null ? stepOf(row, label, input.after) : null;
          if (after && after.kind !== kind) throw new Error(`ステップ ID ${after.id} は${kind === "review" ? "レビューの観点ではありません" : "レビューの観点です（リストの行の後ろを指してください）"}`);
          if (input.goal && kind === "review") throw new Error("レビューの観点には完了条件を付けられません");
          if (input.goal && input.after !== undefined) throw new Error("goal: true の行は after を付けずに足してください（いちばん下に入り、前の完了条件の印は外れます）");
          await approve(`${kind === "review" ? "レビューの観点" : "ステップ"}「${text}」を足す${input.goal ? "（完了条件にする）" : ""}`);
          const step = await d.edits.steps.add(project, row.number, { text, after: input.after, kind, goal: input.goal }, "ai");
          return `${label}の${placeOf(row, step)}にステップ「${step.text}」（ID ${step.id}）を足しました${step.is_goal ? "（完了条件。前の完了条件の印は外れました）" : ""}。`;
        }
        case "set_goal": {
          const step = stepOf(row, label, need(input.step_id, "step_id", input.kind));
          if (step.list_id === null) throw new Error(`ステップ ID ${step.id} はレビューの観点なので、完了条件にできません`);
          if (step.is_goal) return `ステップ ID ${step.id} は、もう${placeOf(row, step)}の完了条件です。`;
          await approve(`ステップ ID ${step.id}「${step.text}」を完了条件にする`);
          await d.edits.steps.setGoal(project, row.number, step.id, "ai");
          return `${label}の${placeOf(row, step)}の完了条件を、ステップ ID ${step.id}「${step.text}」にしました（前の完了条件の印は外れました）。`;
        }
        case "write_review_steps": {
          const texts = (input.texts ?? []).map((t) => t.trim()).filter(Boolean);
          if (texts.length === 0) throw new Error("kind: write_review_steps には texts（見る観点を 1 つ以上）が要ります");
          await approve(`レビューのリストを ${texts.length} 個の観点で書き直す`);
          const written = await d.edits.steps.writeReview(project, row.number, texts, "ai");
          return `${label}のいまの回（${row.round} 回目）のレビューのリストを書き直しました（ID ${written.map((s) => s.id).join("・")}）。見たら check_step でチェックを入れてください。`;
        }
        case "add_finding":
        case "update_finding":
          return runFindingTool(d, project, row, label, { ...input, kind: input.kind }, approve);
        case "edit_step":
        case "remove_step": {
          const step = stepOf(row, label, need(input.step_id, "step_id", input.kind));
          const editing = input.kind === "edit_step";
          const blocked = aiStepBlock(step);
          if (blocked !== null) throw new Error(blocked);
          if (editing) {
            const text = need(input.text, "text", input.kind);
            await approve(`ステップ ID ${step.id} を「${text}」に直す`);
            await d.edits.steps.setText(project, row.number, step.id, text, "ai");
            return `${label}のステップ ID ${step.id} を「${text.trim()}」に直しました。`;
          }
          await approve(`ステップ ID ${step.id}「${step.text}」を消す`);
          await d.edits.steps.remove(project, row.number, step.id, "ai");
          return `${label}のステップ ID ${step.id}「${step.text}」を消しました。`;
        }
        case "add_ref": {
          const kind = need(input.ref_kind, "ref_kind", input.kind);
          const given = need(input.target, "target", input.kind);
          if (input.ref_project !== undefined && kind !== "task") throw new Error("ref_project は ref_kind: task のときだけ使えます");
          const pointed = kind === "task" ? refTaskOf(input, turn, self, project, given) : null;
          const body = { kind, target: pointed?.target ?? d.views.refTargetOf(project, kind, given, turn.workdir), memo: input.memo ?? null };
          // 自分自身・もうある先などは、承認を聞く前に断る
          const target = d.edits.refs.prepare(project, row.number, body);
          const what = pointed?.what ?? `${TASK_REF_KIND_LABELS[kind]}「${target}」`;
          await approve(`参考資料に${what}を足す`);
          const ref = await d.edits.refs.add(project, row.number, body, "ai");
          const missing = await d.views.refMissing(project, ref);
          return `${label}の参考資料に${what}（ID ${ref.id}）を足しました。${missing ? "ただし、いまは見つかりません（パスを確かめてください）。" : ""}`;
        }
        case "remove_ref": {
          const refId = need(input.ref_id, "ref_id", input.kind);
          if (!d.service.tasks.refs.get(row.id, refId)) throw new Error(`${label}に参考資料 ID ${refId} はありません（read_task で ID を確かめてください）`);
          await approve(`参考資料 ID ${refId} を外す`);
          await d.edits.refs.remove(project, row.number, refId, "ai");
          return `${label}の参考資料 ID ${refId} を外しました。`;
        }
        case "add_github":
        case "remove_github":
          return runGitHubLinkTool(d, project, row, label, { kind: input.kind, url: input.url, github_link_id: input.github_link_id }, approve);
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
    },

    /** ステップのチェックを入れる・外す（チェックの付いた行は外さない。作業しているリストに全部入ったら、次へ移すよう案内する） */
    async check(input: { number: number; step_id: number; checked?: boolean; project?: ProjectRef }, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const row = d.service.require(project, input.number);
      const label = taskRef(row, otherProjectName(self, project));
      const step = stepOf(row, label, input.step_id);
      const checked = input.checked ?? true;
      if ((step.checked_at !== null) === checked) return `ステップ ID ${step.id} は、もうチェックが${checked ? "入っています" : "外れています"}。`;
      const blocked = checked ? null : aiStepBlock(step);
      if (blocked !== null) throw new Error(blocked);
      await approveTaskWrite(d, turn, self, project, TASK_TOOLS.check, input, `${label}のステップ ID ${step.id} のチェックを${checked ? "入れる" : "外す"}`);
      await d.edits.steps.check(project, row.number, step.id, checked, "ai");
      const all = d.service.steps.list(row.id);
      const { checked: done, total } = countSteps(step.list_id !== null ? stepsOfList(all, step.list_id) : reviewStepsIn(all, step.round));
      const state = d.service.require(project, row.number).state;
      // 作業しているもの（実装中・修正中はいまのリスト、実装後レビュー中はレビューの観点）を全部チェックしたら、次へ移すよう案内する
      const current = currentStepList(d.service.steps.lists.list(row.id));
      const working = step.list_id !== null ? step.list_id === current?.id && (state === "implementing" || state === "impl_review_fixing") : state === "impl_reviewing";
      const next = nextStateOf(state);
      const hint =
        step.list_id !== null
          ? `全部のステップにチェックが入りました。作業を終えたら、edit_task の state で${next ? `${TASK_STATE_LABELS[next]}（${next}）` : "次の状態"}にしてください（聞かずに移せます）。`
          : "レビューの観点を全部見ました。見つけた指摘を edit_task（add_finding / update_finding）やレビューのファイルに書き終えたら、edit_task の state で実装後レビュー確認（impl_review_checking）にしてください（聞かずに移せます）。";
      return [
        `${label}の${placeOf(row, step)}のステップ ID ${step.id}「${step.text}」のチェックを${checked ? "入れました" : "外しました"}（${stepProgress(done, total)}）。`,
        ...(done === total && working ? [hint] : []),
      ].join("");
    },

    /** 呼んだチャットをつなぐ・外す（つなぐのはどこにもつながっていないときだけ。ほかのタスクにつながっていればつなぎ替えの確かめを案内する） */
    async link(input: { number: number; action?: "link" | "unlink"; project?: ProjectRef }, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const row = d.service.require(project, input.number);
      if (self.project_id !== project.id) throw new Error(OTHER_PROJECT_LINK);
      if (input.action === "unlink") {
        d.chats.unlink(project, row.number, self.id, "ai");
        return `このチャットを${taskRef(row)}から外しました。`;
      }
      const now = d.chats.linkOf(self);
      if (now?.task.id === row.id) return `このチャットは、もう${taskRef(row)}につながっています。`;
      if (now) throw new Error(`このチャットは${taskRef(now.task)}につながっています。つなぎ替えるなら、propose_task の relink_chat で確かめを出してください（押すのは利用者）`);
      d.chats.link(project, row.number, self.id, "ai", false);
      return `このチャットを${taskRef(row)}につなぎました。`;
    },
  };
}
