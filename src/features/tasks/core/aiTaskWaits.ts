// タスクの AI ツール（edit_task）のうち、完了待ち（add_waits・remove_waits。aiTaskWrites.ts から呼ぶ）。決まりは docs/task-waits.md。
// 相手はまとめて受け、1 つでもだめなら全部変えない。承認を聞く前に全部確かめる（聞いたあとで断らないため）
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { Project } from "@shared/projects/types";
import { waitsMark } from "@shared/tasks/tools";
import type { TaskWait, TaskWaitsBody } from "@shared/tasks/waits";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";

export interface WaitToolInput {
  kind: "add_waits" | "remove_waits";
  waits?: { number: number; reason?: string }[];
  wait_numbers?: number[];
}

/** 番号の並び（AI が同じ番号を 2 回渡しても 1 つにする） */
const numbersOf = (list: readonly { number: number }[]): string => [...new Set(list.map((w) => formatTaskNumber(w.number)))].join("・");

type Approve = (what: string) => Promise<void>;

export const runWaitTool = (d: TaskToolDeps, project: Project, row: TaskRow, label: string, input: WaitToolInput, approve: Approve): Promise<string> =>
  input.kind === "add_waits" ? addWaits(d, project, row, label, input, approve) : removeWaits(d, project, row, label, input, approve);

/**
 * 足す。もう付いている相手は理由だけを直す。どちらになるかは承認を聞く前に決め、その分だけを頼む
 * （聞いている間に人が付けた相手・書き直した理由を書き換えない・人が外した待ちを付け直さない）
 */
async function addWaits(d: TaskToolDeps, project: Project, row: TaskRow, label: string, input: WaitToolInput, approve: Approve): Promise<string> {
  const listed = need(input.waits, "waits", input.kind).map((w) => ({ number: w.number, reason: w.reason ?? null }));
  const plan = d.edits.waits.prepare(project, row.number, { add: listed, remove: [], reasons: [] });
  const before = d.service.waits.list(row.id);
  const isIn = (list: readonly { id: number }[]) => (w: TaskWait) => list.some((r) => r.id === w.id);
  const what = [
    plan.added.length > 0 ? `完了待ちに ${numbersOf(plan.added)} を足す` : "",
    plan.reasons.length > 0 ? `${numbersOf(before.filter(isIn(plan.reasons)))} を待つ理由を直す` : "",
  ].filter(Boolean);
  if (what.length === 0) return `${label}には、もう ${numbersOf(listed)} の完了待ちが付いています。`;
  await approve(what.join("・"));
  // 読み直しから保存までに await を挟まない（間にほかの保存が入らない）
  const now = d.service.waits.list(row.id);
  const add = plan.added.filter((w) => !now.some((n) => n.number === w.number));
  const fix = plan.reasons.filter((r) => now.some((n) => n.id === r.id && n.reason === before.find((b) => b.id === r.id)?.reason));
  const { added, reasons } = await d.edits.waits.apply(project, row.number, { add, remove: [], reasons: fix }, "ai");
  const skipped = [...plan.added.filter((w) => !add.includes(w)), ...before.filter((w) => isIn(plan.reasons)(w) && !isIn(fix)(w))];
  // 前から付いていた相手は、チャットの［外す］で外れないよう、新しく付いた相手と分けて伝え、印にも入れない
  return [
    added.length > 0 ? `${label}に ${numbersOf(added)} の完了待ちを付けました${waitsMark({ projectId: project.id, number: row.number, waits: added.map((w) => ({ id: w.id, number: w.number })) })}。` : "",
    reasons.length > 0 ? `${label}の ${numbersOf(reasons)} の完了待ちの理由を直しました。` : "",
    skipped.length > 0 ? `${label}の ${numbersOf(skipped)} の完了待ちは、ほかで変えられたので変えていません。read_task で確かめてください。` : "",
  ].join("");
}

async function removeWaits(d: TaskToolDeps, project: Project, row: TaskRow, label: string, input: WaitToolInput, approve: Approve): Promise<string> {
  const numbers = need(input.wait_numbers, "wait_numbers", input.kind);
  const waits = d.service.waits.list(row.id);
  // 付いていない番号があれば、どれも外さずに断る（AI が番号を取り違えているため）
  const unknown = numbers.filter((n) => !waits.some((w) => w.number === n));
  if (unknown.length > 0) throw new Error(`${label}に ${unknown.map(formatTaskNumber).join("・")} の完了待ちは付いていません（どれも外していません。read_task で確かめてください）`);
  const body: TaskWaitsBody = { add: [], remove: waits.filter((w) => numbers.includes(w.number)).map((w) => w.id), reasons: [] };
  d.edits.waits.prepare(project, row.number, body);
  const asked = numbersOf(numbers.map((number) => ({ number })));
  await approve(`完了待ちから ${asked} を外す`);
  const { removed } = await d.edits.waits.apply(project, row.number, body, "ai");
  // 承認を聞いている間に、人が外して付け直した待ちは残る（別の待ちなので外さない）。外したと伝えないよう、実際に外れた分だけを書く
  if (removed.length === 0) return `${label}の ${asked} の完了待ちは、ほかで変えられたので外していません。read_task で確かめてください。`;
  const left = body.remove.length > removed.length ? "ほかの分は、ほかで変えられたので外していません。read_task で確かめてください。" : "";
  return `${label}から ${numbersOf(removed)} の完了待ちを外しました。${left}`;
}
