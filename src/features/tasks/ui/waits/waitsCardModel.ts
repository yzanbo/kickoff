// チャットの「0145 に 0126・0143 の完了待ちを付けました［外す］」の行の計算（純粋）
import type { AddedWaits } from "@shared/tasks/tools";
import type { TaskDetail } from "@shared/tasks/types";

/**
 * 行の様子: unknown = まだ読めていないか読めない（文だけ。外れたとは言わない）・gone = 付けた待ちがもうない・
 * on = いまも付いている（ids = ［外す］で外す待ち・only = 一部だけ残っているときの、その相手の番号。どれも残っていれば null）。
 * 人が外して付け直した待ちは ID が違うので gone になる（古い行から外させない）
 */
export type WaitsCardState = { kind: "unknown" } | { kind: "gone" } | { kind: "on"; ids: number[]; only: number[] | null };

/** 待つ側の 1 件の読み込みの様子（data の null = タスクがない） */
export interface WaiterRead {
  data: Pick<TaskDetail, "task"> | null | undefined;
  loading: boolean;
  error: string | undefined;
}

/** 読み直している間と失敗したあとの data は、付ける前に読んだ古い中身のことがあるので、そこに待ちがなくても外れたとは言わない */
export function waitsCardStateOf(added: AddedWaits, { data, loading, error }: WaiterRead): WaitsCardState {
  const now = data?.task.waits ?? [];
  const left = added.waits.filter(({ id }) => now.some((w) => w.id === id));
  const settled = data !== undefined && !loading && error === undefined;
  if (left.length === 0) return { kind: settled ? "gone" : "unknown" };
  return { kind: "on", ids: left.map((w) => w.id), only: settled && left.length < added.waits.length ? left.map((w) => w.number) : null };
}
