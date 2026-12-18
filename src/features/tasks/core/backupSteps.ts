// 控えのステップとリストの読み方（純粋な関数）。リストを持つ前の控え（回ごとの実行のリスト）は、DB の移行（schema.ts の v25）と同じ決まりでリストへ読み替える。
// 回ごとのレビューの観点（kind: review の行）は、読むときにレビューの記録へ移す（db/reviewLegacy.ts の reviewsFromRounds）
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskStepList } from "@shared/tasks/steps";
import type { Actor } from "@shared/tasks/types";

/** 控えのリスト（作った順。ステップは何番目かで指す） */
export type BackupStepList = Pick<TaskStepList, "kind" | "number" | "finding_count" | "created_at" | "used_at" | "confirmed_at">;

/** 控えのステップ（list = step_lists の何番目か） */
export interface BackupStep {
  text: string;
  list: number;
  goal: boolean;
  checked_at: string | null;
  checked_by: Actor | null;
}

/** 読んだままの控えのステップ（回を持つ前の控えは round で、リストを持つ控えは list で分かれる） */
export interface ReadStep extends Omit<BackupStep, "list"> {
  round: number;
  list: number | null;
}

/** リストを持つ前の控えの、読み替えに要るもの（steps_confirmed_at = いまの回の確定。at = 時刻の分からない前のリストの時刻） */
interface LegacyRounds {
  round: number;
  state: TaskState;
  steps_confirmed_at: string | null;
  at: string;
}

/**
 * リストを持つ前の控えのステップ（実行の行だけ）を、回の順に「実装 N」へ分ける（ステップのない回は飛ばして番号を詰め、いちばん下の行に印を付ける）。
 * いまの回のリストは、仕様作成なら確定前（下書き）、ほかは steps_confirmed_at。前の回のリストは、その回のいちばん早いチェック（なければ at）で確定済みにする。
 * いまのリストにした時刻はどれも at（同じ時刻なら後に作ったものが、いまのリストなので、いまの回のリスト）
 */
export function listsFromRounds(steps: readonly ReadStep[], b: LegacyRounds): { step_lists: BackupStepList[]; steps: BackupStep[] } {
  const rounds = [...new Set(steps.map((s) => s.round))].sort((x, y) => x - y);
  const step_lists = rounds.map((round, i): BackupStepList => {
    const checks = steps.flatMap((s) => (s.round === round && s.checked_at !== null ? [s.checked_at] : [])).sort();
    const confirmed_at = round < b.round ? (checks[0] ?? b.at) : b.state === "spec_writing" ? null : b.steps_confirmed_at;
    return { kind: "impl", number: i + 1, finding_count: null, created_at: b.at, used_at: b.at, confirmed_at };
  });
  const listed = steps.map(({ round, ...s }): BackupStep => ({ ...s, list: rounds.indexOf(round), goal: false }));
  const bottoms = new Map(listed.map((s, i) => [s.list, i]));
  return { step_lists, steps: listed.map((s, i) => (bottoms.get(s.list) === i ? { ...s, goal: true } : s)) };
}

/** 印は 1 つのリストに 1 つ（いくつもあれば、いちばん下の印だけ残す。DB の一意の索引に合わせる） */
export function oneGoalPerList(steps: readonly BackupStep[]): BackupStep[] {
  const kept = new Map(steps.flatMap((s, i): [number, number][] => (s.goal ? [[s.list, i]] : [])));
  return steps.map((s, i) => ({ ...s, goal: kept.get(s.list) === i }));
}

/** 控えのステップのリストが合っているか（どの行もどれかのリストを指し、種類と番号の組は 1 つずつ。合わなければ理由） */
export function stepListsProblem(lists: readonly BackupStepList[], steps: readonly Pick<ReadStep, "list">[]): string | null {
  const keys = lists.map((l) => `${l.kind}:${l.number}`);
  if (new Set(keys).size !== keys.length) return "ステップのリストの種類と番号が重なっています";
  if (steps.some((s) => s.list === null || s.list >= lists.length)) return "リストのないステップがあります";
  return null;
}
