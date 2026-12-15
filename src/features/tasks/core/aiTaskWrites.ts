// タスクの AI のツールの変えるもの（edit_candidate・create_task・edit_task・check_step・link_chat）。どれも聞かずに使わせ、人か AI かは "ai" で残す。
// AI に許す範囲（確定したステップは足すだけ・聞かずに移せる状態は flow.ts の aiCanMove・つなぐのは呼んだチャットだけ）は先に確かめ、合わないものは確かめ（propose_task）を案内する。
// 作ったタスクには呼んだチャットをつなぐ（ほかのタスクにつながっていれば、つなぎ替えの確かめを出す）。
// タスクを消す・ほかのチャットをつなぐ・タスク候補を完了・取消にするのは入れない
import path from "node:path";
import { TASK_STATE_LABELS, taskNumberLabel, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { aiCanMove, stepProgress } from "@shared/tasks/flow";
import { countSteps, STEP_KIND_LABELS, stepsIn, type StepKind } from "@shared/tasks/steps";
import { taskNameOf } from "@shared/tasks/names";
import { positiveNumberOf, taskRefTarget } from "@shared/tasks/refs";
import { TASK_TOOLS, type CandidateEditKind, type TaskEditKind } from "@shared/tasks/tools";
import { TASK_REF_KIND_LABELS, type TaskRefKind, type TaskStep } from "@shared/tasks/types";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { approveTaskWrite, need, OTHER_PROJECT_LINK, otherProjectName, taskRef, toolTarget, type TaskToolDeps } from "./aiTaskBase";
import { runFindingTool } from "./aiTaskFindings";
import { proposalText } from "./aiText";
import type { TaskRow } from "./db/tasks";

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
  texts?: string[];
  ref_kind?: TaskRefKind;
  target?: string;
  ref_project?: ProjectRef;
  memo?: string;
  ref_id?: number;
  name?: string;
  reason?: string;
  state?: TaskState;
} & Partial<Omit<Parameters<typeof runFindingTool>[4], "kind">>;

/** 聞かずに移せないときの理由と、代わりにすること（label は taskRef） */
function moveRefused(row: TaskRow, to: TaskState, label: string): string {
  const from = TASK_STATE_LABELS[row.state];
  if (row.state === "considering" && (to === "ready" || to === "running"))
    return `${label}は検討中です。先にステップを下書きして、実行待ちにする確かめ（propose_task の confirm_steps）を出してください（実行待ちにするのは利用者）。`;
  if (to === "done") return `${label}を完了にするのは利用者だけです（${from}のまま利用者に伝えてください）。`;
  if (to === "review_fixing") return `${label}をレビュー指摘修正中にするのは利用者だけです（利用者が直す指摘を選んで始めます）。`;
  if (to === "cancelled") return `取消にするなら、propose_task の cancel で確かめを出してください（取消にするのは利用者）。`;
  if (row.state === "cancelled") return `${label}は取消です。続けるなら、戻す確かめ（propose_task の restore）を出してください（戻すのは利用者）。`;
  return `${label}は${from}なので、${TASK_STATE_LABELS[to]}には移せません。`;
}

/** 移したあとに次にすること（なければ空） */
const AFTER_MOVE: Partial<Record<TaskState, string>> = {
  review_waiting: "レビューを頼むか、そのまま完了にするかは利用者が決めます（指摘修正後は再レビューが必要です）。",
  reviewing:
    "始めにいまの回のレビューのリストに見る観点を書き（edit_task の write_review_steps）、見たら check_step でチェックを入れます。見つけた問題は edit_task の add_finding で登録し（再指摘は update_finding で未対応に戻す）、終えたら確認待ちにしてください。",
  confirming: "利用者がレビュー指摘を読んで、指摘を選んで修正するか、見送るか、完了にするかを決めます。",
  considering:
    "ステップの新しい回を始めました（実行のリストは空。前の回は残ります）。新しい回の実行のステップを下書きして（edit_task の add_step）、実行待ちにする確かめ（propose_task の confirm_steps）を出してください。",
};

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

  /** いまの回のステップ（label は taskRef。共通のチャットからほかのプロジェクトを指せば、番号の前にプロジェクトの名前） */
  const stepOf = (row: TaskRow, label: string, stepId: number): TaskStep => {
    const step = d.service.tasks.steps.get(row.id, stepId);
    if (!step) throw new Error(`${label}にステップ ID ${stepId} はありません（read_task で ID を確かめてください）`);
    if (step.round !== row.round) throw new Error(`ステップ ID ${stepId} は前の回（${step.round} 回目）のものなので変えられません。いまの回（${row.round} 回目）のステップを使ってください`);
    return step;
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
    async candidates(input: { kind: CandidateEditKind; project?: ProjectRef; title?: string; heading?: string | null; name?: string; content?: string; path?: string }, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const approve = (what: string) => approveTaskWrite(d, turn, self, project, TASK_TOOLS.candidate, input, what);
      const candidateDir = d.service.candidateDirOf(project);
      switch (input.kind) {
        case "add": {
          const title = need(input.title, "title", input.kind);
          await approve(`タスク候補「${title}」を足す`);
          const item = await d.structure.addCandidate(project, { title, heading: input.heading ?? null, content: input.content }, "ai");
          return `タスク候補「${item.path}」を足しました（ファイル: \`${path.join(candidateDir, item.path)}\`）。`;
        }
        case "move": {
          const rel = need(input.path, "path", input.kind);
          if (input.title === undefined && input.heading === undefined) throw new Error("kind: move には title か heading が要ります");
          await d.service.candidateItem(project, rel);
          await approve(`タスク候補「${rel}」を動かす`);
          const item = await d.structure.moveCandidate(project, rel, { title: input.title, heading: input.heading }, "ai");
          return item.path === rel ? `タスク候補「${rel}」は、もともとその名前です。` : `タスク候補「${rel}」を「${item.path}」に動かしました（ノートのチャットと確かめも付いていきます）。`;
        }
        case "trash": {
          const rel = need(input.path, "path", input.kind);
          await d.service.candidateItem(project, rel);
          await approve(`タスク候補「${rel}」をゴミ箱へ入れる`);
          await d.structure.trashCandidate(project, rel);
          return `タスク候補「${rel}」を Kickoff のゴミ箱へ入れました（3 日は戻せます）。`;
        }
        case "add_folder": {
          const heading = need(input.heading, "heading", input.kind);
          await approve(`タスク候補のフォルダ「${heading}」を作る`);
          const made = await d.structure.folders.add(project, heading, "ai");
          return `タスク候補のフォルダ「${made}」を作りました（候補は edit_candidate の add・move の heading で入れます）。`;
        }
        case "rename_folder": {
          const heading = need(input.heading, "heading", input.kind);
          const name = need(input.name, "name", input.kind);
          await d.structure.folders.existing(project, heading);
          await approve(`タスク候補のフォルダ「${heading}」の名前を「${name}」に変える`);
          const next = await d.structure.folders.rename(project, heading, name, "ai");
          return next === heading ? `タスク候補のフォルダ「${heading}」は、もともとその名前です。` : `タスク候補のフォルダ「${heading}」を「${next}」に変えました（中の候補・ノートのチャット・確かめも付いていきます）。`;
        }
        case "trash_folder": {
          const heading = need(input.heading, "heading", input.kind);
          await d.structure.folders.existing(project, heading);
          await approve(`タスク候補のフォルダ「${heading}」を中の候補ごとゴミ箱へ入れる`);
          const rel = await d.structure.folders.trash(project, heading);
          return `タスク候補のフォルダ「${rel}」を中の候補ごと Kickoff のゴミ箱へ入れました（3 日は戻せます）。`;
        }
      }
    },

    /** タスクを作る（名前かタスク候補から。番号付きのフォルダを作って検討中に） */
    async create(input: { project?: ProjectRef; name?: string; from_candidate?: string }, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const name = input.name?.trim() || null;
      const from = input.from_candidate?.trim() || null;
      if ((name === null) === (from === null)) throw new Error("name か from_candidate のどちらか 1 つを渡してください");
      if (from !== null && (await d.service.candidateItem(project, from)).state !== "open") throw new Error(`タスク候補「${from}」は完了・取消なので、タスク化できません（戻すのは利用者）`);
      await approveTaskWrite(d, turn, self, project, TASK_TOOLS.create, input, from !== null ? `タスク候補「${from}」をタスク化する` : `タスク「${name}」を作る`);
      const row = await d.structure.create(project, from !== null ? { from_candidate: from } : { name: name! }, "ai");
      const made = `${taskRef(row, otherProjectName(self, project))}を作りました（検討中。フォルダ: \`${d.service.folderPathOf(project, row.folder)}\`）。番号と名前を利用者に伝えてください。`;
      return made + (await linkCreated(self, project, row));
    },

    /** タスクを変える（ステップ・参考資料・名前・取消の理由・状態を移す） */
    async edit(input: EditTaskInput, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const row = d.service.require(project, input.number);
      const label = taskRef(row, otherProjectName(self, project));
      const approve = (what: string) => approveTaskWrite(d, turn, self, project, TASK_TOOLS.edit, input, `${label}の${what}`);
      switch (input.kind) {
        case "add_step": {
          const text = need(input.text, "text", input.kind);
          const kind = input.step_kind ?? "run";
          const list = `${STEP_KIND_LABELS[kind]}のリスト`;
          if (input.after != null && stepOf(row, label, input.after).kind !== kind) throw new Error(`ステップ ID ${input.after} は${list}にありません`);
          await approve(`${list}に「${text}」を足す`);
          const step = await d.edits.steps.add(project, row.number, text, input.after, "ai", kind);
          return `${label}の${list}にステップ「${step.text}」（ID ${step.id}）を足しました。`;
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
          // 確定した実行のステップは足すだけ（完了条件を黙って消されないように、消す・書き換えるは人が押す確かめ）。レビューのリストは AI の番に書くものなので聞かない
          if (step.kind === "run" && row.steps_confirmed_at !== null) {
            throw new Error(`${label}のステップは確定済みなので、AI は${editing ? "書き換え" : "消せ"}ません。propose_task の edit_steps（${editing ? "replace" : "remove"}）で確かめを出してください（押すのは利用者）`);
          }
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
        case "state": {
          const to = need(input.state, "state", input.kind);
          if (row.state === to) return `${label}は、もう${TASK_STATE_LABELS[to]}です。`;
          if (!aiCanMove(row.state, to)) throw new Error(moveRefused(row, to, label));
          await approve(`状態を${TASK_STATE_LABELS[to]}にする`);
          const workplace = to === "reviewing" ? (self.worktree_path ? { kind: "worktree" as const, worktree_path: self.worktree_path } : { kind: "main" as const, worktree_path: null }) : undefined;
          await d.edits.setState(project, row.number, to, "ai", { workplace });
          d.turnNotes.moved(turn.chatId, project.id, row.number, to);
          return `${label}を${TASK_STATE_LABELS[to]}にしました。${AFTER_MOVE[to] ?? ""}`;
        }
      }
    },

    /** ステップのチェックを入れる・外す（実行中で実行のリスト・レビュー中でレビューのリストに全部入ったら、次へ移すよう案内する） */
    async check(input: { number: number; step_id: number; checked?: boolean; project?: ProjectRef }, turn: Turn): Promise<string> {
      const { self, project } = toolTarget(d, turn, input.project);
      const row = d.service.require(project, input.number);
      const label = taskRef(row, otherProjectName(self, project));
      const step = stepOf(row, label, input.step_id);
      const checked = input.checked ?? true;
      if ((step.checked_at !== null) === checked) return `ステップ ID ${step.id} は、もうチェックが${checked ? "入っています" : "外れています"}。`;
      await approveTaskWrite(d, turn, self, project, TASK_TOOLS.check, input, `${label}のステップ ID ${step.id} のチェックを${checked ? "入れる" : "外す"}`);
      await d.edits.steps.check(project, row.number, step.id, checked, "ai");
      const { checked: done, total } = countSteps(stepsIn(d.service.tasks.steps.list(row.id), row.round, step.kind));
      const state = d.service.require(project, row.number).state;
      const all = done === total && (step.kind === "run" ? state === "running" : state === "reviewing");
      const next =
        step.kind === "run"
          ? "全部のステップにチェックが入りました。作業を終えたら、edit_task の state でレビュー待ち（review_waiting）にしてください（聞かずに移せます）。"
          : "レビューのリストを全部見ました。見つけた指摘を edit_task（add_finding / update_finding）やレビューのファイルに書き終えたら、edit_task の state で確認待ち（confirming）にしてください（聞かずに移せます）。";
      return [
        `${label}の${STEP_KIND_LABELS[step.kind]}のリストのステップ ID ${step.id}「${step.text}」のチェックを${checked ? "入れました" : "外しました"}（${stepProgress(done, total)}）。`,
        ...(all ? [next] : []),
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
