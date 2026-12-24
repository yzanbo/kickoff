// タスクの AI ツール（edit_task）のうち、完了待ち（add_waits・remove_waits。aiTaskWrites.ts から呼ぶ）。決まりは docs/task-waits.md。
// 相手はまとめて受け、1 つでもだめなら全部変えない。承認を聞く前に全部確かめる（聞いたあとで断らないため）
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { Project } from "@shared/projects/types";
import { waitsMark } from "@shared/tasks/tools";
import type { TaskWaitsBody } from "@shared/tasks/waits";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";

export interface WaitToolInput {
  kind: "add_waits" | "remove_waits";
  waits?: { number: number; reason?: string }[];
  wait_numbers?: number[];
}

const numbersOf = (list: readonly { number: number }[]): string => list.map((w) => formatTaskNumber(w.number)).join("・");

/** 足す・外すを、保存と同じ差分の形にする（付いていない番号を外すよう言われたら、どれも外さずに断る。AI が番号を取り違えているため） */
function bodyOf(d: TaskToolDeps, row: TaskRow, label: string, input: WaitToolInput): TaskWaitsBody {
  if (input.kind === "add_waits") return { add: need(input.waits, "waits", input.kind).map((w) => ({ number: w.number, reason: w.reason ?? null })), remove: [], reasons: [] };
  const numbers = need(input.wait_numbers, "wait_numbers", input.kind);
  const waits = d.service.waits.list(row.id);
  const unknown = numbers.filter((n) => !waits.some((w) => w.number === n));
  if (unknown.length > 0) throw new Error(`${label}に ${unknown.map(formatTaskNumber).join("・")} の完了待ちは付いていません（どれも外していません。read_task で確かめてください）`);
  return { add: [], remove: waits.filter((w) => numbers.includes(w.number)).map((w) => w.id), reasons: [] };
}

export async function runWaitTool(
  d: TaskToolDeps,
  project: Project,
  row: TaskRow,
  label: string,
  input: WaitToolInput,
  approve: (what: string) => Promise<void>,
): Promise<string> {
  const body = bodyOf(d, row, label, input);
  d.edits.waits.prepare(project, row.number, body);
  const asked = numbersOf(input.kind === "add_waits" ? body.add : (input.wait_numbers ?? []).map((number) => ({ number })));
  await approve(input.kind === "add_waits" ? `完了待ちに ${asked} を足す` : `完了待ちから ${asked} を外す`);
  const { added, removed, reasons } = await d.edits.waits.apply(project, row.number, body, "ai");
  if (input.kind === "remove_waits") {
    // 承認を聞いている間に、人が外して付け直した待ちは残る（別の待ちなので外さない）。外したと伝えないよう、実際に外れた分だけを書く
    if (removed.length === 0) return `${label}の ${asked} の完了待ちは、ほかで変えられたので外していません。read_task で確かめてください。`;
    const left = body.remove.length > removed.length ? "ほかの分は、ほかで変えられたので外していません。read_task で確かめてください。" : "";
    return `${label}から ${numbersOf(removed)} の完了待ちを外しました。${left}`;
  }
  // 前から付いていた相手は、チャットの［外す］で外れないよう、新しく付いた相手と分けて伝え、印にも入れない
  const parts = [
    added.length > 0 ? `${label}に ${numbersOf(added)} の完了待ちを付けました${waitsMark({ projectId: project.id, number: row.number, waits: added.map((w) => ({ id: w.id, number: w.number })) })}。` : "",
    reasons.length > 0 ? `${label}の ${numbersOf(reasons)} の完了待ちの理由を直しました。` : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join("") : `${label}には、もう ${asked} の完了待ちが付いています。`;
}
