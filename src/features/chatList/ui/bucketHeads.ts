// どのまとまりに入るか（まとまりのキーと見出し。決まりと形は buckets.ts の先頭）。チャット・下書き・作業場所から見出しを作る。
// bucketChats が使い、パネルのタブのまとまり（useTabClusters）もタブの中身からこれで決める
import { isClosedState, NO_TASK_LABEL, TASK_PHASE_LABELS, TASK_PHASES, TASK_STATE_LABELS, taskPhaseOf, taskTitle, type TaskPhase } from "@shared/chat/chatTask";
import { boardColumnOf } from "@shared/chat/state";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import type { BoardColumn, Chat } from "@shared/chat/types";
import { URGENCY_ORDER } from "@shared/chatList/urgency";
import { workplaceOf } from "@/foundation/ui/workplace/workplace";
import { workplaceHue } from "@/foundation/ui/workplace/workplaceHue";
import type { BucketBy, BucketContext, BucketHead, BucketOptions, DraftTarget, HeadTask } from "./buckets";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { chatStateOf } from "@shared/chat/stateCounts";

/** プロジェクトのまとまりのキー（ほかのまとまりのキーの根） */
export const projectKey = (projectId: number) => `p${projectId}`;

/** まとまりのキー: 親があれば親につなぎ、なければ scope のプロジェクトの下（scope もなければそのまま） */
const keyAt = (local: string, scope: number | undefined, parent: string | undefined) =>
  parent !== undefined ? `${parent}/${local}` : scope === undefined ? local : `${projectKey(scope)}/${local}`;

/** グループ（null はグループなし）・固定・アーカイブ済みのまとまりのキー（まとまりがまだないとき（開閉をそろえる）にも使う） */
export const groupKey = (projectId: number, groupId: number | null) => keyAt(groupId === null ? "ungrouped" : `g${groupId}`, projectId, undefined);
export const pinnedKey = (projectId: number) => keyAt("pinned", projectId, undefined);
export const archivedKey = (projectId: number) => keyAt("archived", projectId, undefined);

/** 本体（新しいチャット・下書きの作業場所） */
const MAIN_PLACE = { worktree_path: null, branch: null };

/** プロジェクトのまとまり（並び projects を渡したときは、そこにないプロジェクトのまとまりは作らない = undefined） */
function projectHead(projectId: number, ctx: BucketContext, parent?: string): BucketHead | undefined {
  const project = ctx.projects?.find((p) => p.id === projectId);
  if (ctx.projects && !project) return undefined;
  return { key: parent === undefined ? projectKey(projectId) : `${parent}/${projectKey(projectId)}`, kind: "project", label: project?.name ?? "", projectId, project };
}

/** グループのまとまり（グループがもうない・読み込み中・null ならグループなし） */
function groupHead(projectId: number, groupId: number | null | undefined, ctx: BucketContext, parent?: string): BucketHead {
  const group = groupId == null ? undefined : ctx.groupsOf?.(projectId).find((g) => g.id === groupId);
  if (!group) return { key: keyAt("ungrouped", projectId, parent), kind: "ungrouped", label: NO_GROUP_LABEL, title: "グループに入っていないチャット", projectId };
  return { key: keyAt(`g${group.id}`, projectId, parent), kind: "group", label: group.name, title: `グループ: ${group.name}`, projectId, group };
}

/** 作業場所のまとまり（見出しはサイドバー・ボードと同じ workplaceOf） */
export function workplaceHead(projectId: number, chat: Pick<Chat, "worktree_path" | "branch">, ctx: Pick<BucketContext, "worktreesOf" | "worktreesOutdated">, parent?: string): BucketHead {
  const list = ctx.worktreesOf?.(projectId);
  const place = workplaceOf(chat, list, ctx.worktreesOutdated?.(projectId));
  return {
    key: keyAt(`w:${place.key || "main"}`, projectId, parent),
    kind: "worktree",
    label: place.name || "本体",
    title: place.title,
    projectId,
    place,
    hue: workplaceHue(projectId, place, list),
  };
}

/** タスクのまとまり（見出しは番号と名前。チャットに添えたタスクのつながり方は、チャットごとに違うので持たない） */
function taskHead(projectId: number, task: HeadTask, parent?: string): BucketHead {
  const { number, name } = task;
  const label = taskTitle({ number, name });
  const head = { key: keyAt(`t:${number}`, projectId, parent), kind: "task" as const, label, projectId };
  if (task.state === null) return { ...head, title: `タスク: ${label}`, task: { number, name, state: null } };
  return { ...head, title: `タスク: ${label}（${TASK_STATE_LABELS[task.state]}）`, task: { number, name, state: task.state, state_changed_at: task.state_changed_at, ...(task.waits && { waits: task.waits }) } };
}

const untaskedHead = (projectId: number, parent?: string): BucketHead => ({
  key: keyAt("t:none", projectId, parent),
  kind: "untasked",
  label: NO_TASK_LABEL,
  title: "タスクにつながっていないチャット",
  projectId,
});

/** タスクの状態の列（状態の大グループごと。null はタスクなしの列。細かい状態はカードの状態のチップで見せる） */
const taskPhaseHead = (phase: TaskPhase | null, scope: number | undefined, parent: string | undefined): BucketHead => ({
  key: keyAt(`phase:${phase ?? "none"}`, scope, parent),
  kind: "taskPhase",
  label: phase === null ? NO_TASK_LABEL : TASK_PHASE_LABELS[phase],
  projectId: scope,
  taskPhase: phase,
});

const statusHead = (column: BoardColumn, scope: number | undefined, parent: string | undefined): BucketHead => ({
  key: keyAt(`status:${column}`, scope, parent),
  kind: "status",
  label: COLUMN_LOOKS[column].label,
  projectId: scope,
  column,
});

const pinnedHead = (scope: number | undefined, parent?: string): BucketHead => ({ key: keyAt("pinned", scope, parent), kind: "pinned", label: "固定", title: "固定したチャット", projectId: scope });

const archivedHead = (scope: number | undefined): BucketHead => ({
  key: keyAt("archived", scope, undefined),
  kind: "archived",
  label: "アーカイブ済み",
  title: "アーカイブ済みのチャット",
  projectId: scope,
});

/** その階層で、チャットが入るまとまり（状態で分けるとき、columns にない列なら undefined） */
function levelHead(chat: Chat, by: BucketBy | undefined, ctx: BucketContext, columns: readonly BoardColumn[], scope: number | undefined, parent?: string): BucketHead | undefined {
  switch (by) {
    case undefined:
      return { key: keyAt("all", scope, parent), kind: "all", label: "", projectId: scope };
    case "project":
      return projectHead(chat.project_id, ctx, parent);
    case "group":
      return groupHead(chat.project_id, chat.group_id, ctx, parent);
    case "worktree":
      return workplaceHead(chat.project_id, chat, ctx, parent);
    case "status": {
      const column = boardColumnOf(chatStateOf(chat, ctx.pending));
      return columns.includes(column) ? statusHead(column, scope, parent) : undefined;
    }
    case "task":
      return chat.task ? taskHead(chat.project_id, chat.task, parent) : untaskedHead(chat.project_id, parent);
    case "taskState":
      return taskPhaseHead(chat.task ? taskPhaseOf(chat.task.state) : null, scope, parent);
    // 分け方を足して書き忘れると、ここが型の検査で落ちる（黙って undefined を返すと、チャットが一覧から消える）
    default:
      return by satisfies never;
  }
}

/** プロジェクトにまたがって分けるもの（状態・タスクの状態。まとめないときも）: キーをチャットのプロジェクトの下に置かない */
const crossProject = (by: BucketBy | undefined) => by === "status" || by === "taskState" || by === undefined;

/**
 * チャットが入るまとまり（いちばん外の階層。パネルのタブのまとまりにも使う）: アーカイブ済みを抜き出すならアーカイブ済み → 固定を抜き出すなら固定 →
 * 分け方のまとまり。固定・アーカイブ済みはプロジェクトごと（状態だけで分けるときは、プロジェクトにまたがって 1 つ）
 */
export function chatHead(
  chat: Chat,
  by: BucketBy | undefined,
  ctx: BucketContext,
  { pinned = false, archived = "keep", columns = URGENCY_ORDER, project }: Pick<BucketOptions, "pinned" | "archived" | "columns" | "project"> = {},
  parent?: string,
): BucketHead | undefined {
  const scope = crossProject(by) ? project : chat.project_id;
  if (chat.archived_at) {
    if (archived === "drop") return undefined;
    if (archived === "tail") return archivedHead(scope);
  } else if (pinned && chat.pinned && (pinned !== "nested" || by === "status" || by === undefined)) {
    // 中の先頭に入れる（nested）のは見出しに分けるまとめ方だけ。状態で分けるときとまとめないときは、外に抜き出す
    return pinnedHead(scope, parent);
  }
  return levelHead(chat, by, ctx, columns, project, parent);
}

/**
 * 下書きを送るとつなぐタスク（なければ undefined）。下書きが覚えているのは番号と始めたときの名前だけなので、名前と状態は一覧の、いまのものを使う。
 * 一覧にもうないタスクは、消すとチャットからも外れるのと同じく、ないものとする。一覧がまだ届いていない・読めない間は、チャットが一覧を待たずに
 * つながったタスクのまとまりに並ぶのと同じく、覚えた番号と名前で決める
 */
function draftTask({ projectId, task }: DraftTarget, ctx: BucketContext): HeadTask | undefined {
  if (!task) return undefined;
  const list = ctx.tasksOf?.(projectId);
  return list ? list.find((t) => t.number === task.number) : { number: task.number, name: task.name, state: null };
}

/**
 * 下書きを送るとつなぐタスクの大グループ（ボードのタスクの状態の列で、下書きの入る列）。つながないもの・一覧がまだ届かず状態の分からないものは null（タスクなしの列）
 */
export function draftTaskPhase(target: DraftTarget, ctx: BucketContext): TaskPhase | null {
  const state = draftTask(target, ctx)?.state ?? null;
  return state === null ? null : taskPhaseOf(state);
}

/** 下書きが入るまとまり（状態で分けるときは入れない = undefined）。ボードのタスクの状態の列は、まとまりの下書きを読まず draftTaskPhase で入れる */
export function draftHead(target: DraftTarget, by: BucketBy | undefined, ctx: BucketContext, project?: number): BucketHead | undefined {
  switch (by) {
    case undefined:
      return { key: keyAt("all", project, undefined), kind: "all", label: "", projectId: project };
    case "project":
      return projectHead(target.projectId, ctx);
    case "group":
      return groupHead(target.projectId, target.group, ctx);
    case "worktree":
      return workplaceHead(target.projectId, target.worktree ? { worktree_path: target.worktree, branch: null } : MAIN_PLACE, ctx);
    case "task": {
      const task = draftTask(target, ctx);
      return task ? taskHead(target.projectId, task) : untaskedHead(target.projectId);
    }
    case "taskState":
      return taskPhaseHead(draftTaskPhase(target, ctx), project, undefined);
    case "status":
      return undefined;
    // 分け方を足して書き忘れると、ここが型の検査で落ちる（黙って undefined を返すと、下書きが一覧から消える）
    default:
      return by satisfies never;
  }
}

/** そのプロジェクトのグループのまとまり（サイドバーと同じ並び）とグループなし（チャットがなくても出すときの見出し） */
export function groupHeads(projectId: number, ctx: BucketContext): BucketHead[] {
  return [...(ctx.groupsOf?.(projectId) ?? []).map((g) => groupHead(projectId, g.id, ctx)), groupHead(projectId, null, ctx)];
}

/** そのプロジェクトの完了・取消のほかのタスクのまとまりとタスクなし（チャットがなくても出す見出し。完了・取消はチャットのあるときだけ出す） */
function taskSeeds(projectId: number, ctx: BucketContext): BucketHead[] {
  const open = (ctx.tasksOf?.(projectId) ?? []).filter((t) => !isClosedState(t.state));
  return [...open.map((t) => taskHead(projectId, t)), untaskedHead(projectId)];
}

/** チャットがなくても出せる見出し（keepEmpty で残すかを決める） */
export function seedHeads(by: BucketBy | undefined, options: BucketOptions, columns: readonly BoardColumn[], top: boolean, scope: number | undefined, parent?: string): BucketHead[] {
  if (by === "status") return columns.map((c) => statusHead(c, scope, parent));
  if (by === "taskState") return [...TASK_PHASES, null].map((phase) => taskPhaseHead(phase, scope, parent));
  if (!top) return [];
  const projectIds = options.project !== undefined ? [options.project] : (options.projects ?? []).map((p) => p.id);
  if (by === "group") return projectIds.flatMap((id) => groupHeads(id, options));
  if (by === "task") return projectIds.flatMap((id) => taskSeeds(id, options));
  if (by === "project") return (options.projects ?? []).flatMap((p) => projectHead(p.id, options) ?? []);
  return [];
}
