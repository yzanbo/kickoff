// タスクの AI のツールのうち、参考資料を変えるもの（edit_task の add_ref・remove_ref）。自分自身・もうある先などは、承認を聞く前に断る。
// ほかのプロジェクトのタスクを指せるのは、呼んだチャットが読めるプロジェクトだけ（toolTarget）
import { taskNumberLabel } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { positiveNumberOf, taskRefTarget } from "@shared/tasks/refs";
import { TASK_REF_KIND_LABELS, type TaskRefKind } from "@shared/tasks/types";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { need, otherProjectName, taskRef, toolTarget, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";

/** 参考資料を変える edit_task の引数 */
export interface RefToolInput {
  kind: "add_ref" | "remove_ref";
  ref_kind?: TaskRefKind;
  target?: string;
  ref_project?: string | number;
  memo?: string;
  ref_id?: number;
}

type Turn = Pick<AiTurn, "chatId" | "ask" | "workdir">;

/**
 * 参考資料にするタスク（target = 番号。ref_project = そのプロジェクトで、省けば変えるタスクと同じ。指せるのは呼んだチャットが読めるプロジェクトだけ）。
 * 先の書き方（ほかのプロジェクトなら「プロジェクト ID:番号」）と、結果の文の呼び名（呼んだチャットから見て、ほかのプロジェクトなら番号の前に名前）
 */
function refTaskOf(d: TaskToolDeps, input: RefToolInput, turn: Turn, self: Chat, project: Project, given: string): { target: string; what: string } {
  const number = positiveNumberOf(given.trim());
  if (number === null) throw new Error("ref_kind: task の target はタスクの番号だけです（ほかのプロジェクトのタスクは ref_project でプロジェクトを指します）");
  const owner = input.ref_project === undefined ? project : toolTarget(d, turn, input.ref_project).project;
  const t = d.service.tasks.get(owner.id, number);
  if (!t) throw new Error(`タスク ${taskNumberLabel(number, otherProjectName(self, owner))} は見つかりません（list_tasks で番号を確かめてください）`);
  return { target: taskRefTarget(owner.id, t.number, project.id), what: taskRef(t, otherProjectName(self, owner)) };
}

/** 参考資料を足す・外す（approve は承認を聞く） */
export async function runRefTool(
  d: TaskToolDeps,
  target: { project: Project; row: TaskRow; label: string; self: Chat; turn: Turn },
  input: RefToolInput,
  approve: (what: string) => Promise<void>,
): Promise<string> {
  const { project, row, label, self, turn } = target;
  if (input.kind === "remove_ref") {
    const refId = need(input.ref_id, "ref_id", input.kind);
    if (!d.service.tasks.refs.get(row.id, refId)) throw new Error(`${label}に参考資料 ID ${refId} はありません（read_task で ID を確かめてください）`);
    await approve(`参考資料 ID ${refId} を外す`);
    await d.edits.refs.remove(project, row.number, refId, "ai");
    return `${label}の参考資料 ID ${refId} を外しました。`;
  }
  const kind = need(input.ref_kind, "ref_kind", input.kind);
  const given = need(input.target, "target", input.kind);
  if (input.ref_project !== undefined && kind !== "task") throw new Error("ref_project は ref_kind: task のときだけ使えます");
  const pointed = kind === "task" ? refTaskOf(d, input, turn, self, project, given) : null;
  const body = { kind, target: pointed?.target ?? d.views.refTargetOf(project, kind, given, turn.workdir), memo: input.memo ?? null };
  // 自分自身・もうある先などは、承認を聞く前に断る
  const prepared = d.edits.refs.prepare(project, row.number, body);
  const what = pointed?.what ?? `${TASK_REF_KIND_LABELS[kind]}「${prepared}」`;
  await approve(`参考資料に${what}を足す`);
  const ref = await d.edits.refs.add(project, row.number, body, "ai");
  const missing = await d.views.refMissing(project, ref);
  return `${label}の参考資料に${what}（ID ${ref.id}）を足しました。${missing ? "ただし、いまは見つかりません（パスを確かめてください）。" : ""}`;
}
