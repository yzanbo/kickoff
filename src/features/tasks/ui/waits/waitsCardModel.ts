// チャットの「0145 に 0126・0143 の完了待ちを付けました［外す］」の行の計算（純粋）
import type { AddedWaits } from "@shared/tasks/tools";
import type { TaskDetail } from "@shared/tasks/types";

/**
 * 行の様子: unknown = まだ読めていないか読めない（文だけ。外れたとは言わない）・gone = 付けた待ちがもうない・on = いまも付いている（ids = ［外す］で外す待ち）。
 * 人が外して付け直した待ちは ID が違うので gone になる（古い行から外させない）
 */
export type WaitsCardState = { kind: "unknown" } | { kind: "gone" } | { kind: "on"; ids: number[] };

/** detail は待つ側の 1 件（undefined = まだ・読めない。null = タスクがない） */
export function waitsCardStateOf(added: AddedWaits, detail: Pick<TaskDetail, "task"> | null | undefined): WaitsCardState {
  if (detail === undefined) return { kind: "unknown" };
  const now = detail?.task.waits ?? [];
  const ids = added.waits.map((w) => w.id).filter((id) => now.some((w) => w.id === id));
  return ids.length === 0 ? { kind: "gone" } : { kind: "on", ids };
}
