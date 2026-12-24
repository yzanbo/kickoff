// チャットの「0145 に 0126・0143 の完了待ちを付けました［外す］」の行の計算（純粋）
import type { AddedWaits } from "@shared/tasks/tools";
import type { TaskWait } from "@shared/tasks/waits";

/**
 * 行の様子: unknown = まだ読めていないか読めない（文だけ。外れたとは言わない）・gone = 付けた待ちがもうない・
 * on = いまも付いている（ids = ［外す］で外す待ち・only = 一部だけ残っているときの、その相手の番号。どれも残っていれば null）。
 * 人が外して付け直した待ちは ID が違うので gone になる（古い行から外させない）
 */
export type WaitsCardState = { kind: "unknown" } | { kind: "gone" } | { kind: "on"; ids: number[]; only: number[] | null };

/** now = 待つ側にいま付いている待ち（読めていなければ空）・lost = もうないと確かめた待ち（useLostWaits。確かめていないものは、外れたとは言わない） */
export function waitsCardStateOf(added: AddedWaits, now: readonly TaskWait[], lost: readonly number[]): WaitsCardState {
  const left = added.waits.filter(({ id }) => now.some((w) => w.id === id));
  const known = added.waits.length === left.length + added.waits.filter(({ id }) => lost.includes(id)).length;
  if (left.length === 0) return { kind: known ? "gone" : "unknown" };
  return { kind: "on", ids: left.map((w) => w.id), only: known && left.length < added.waits.length ? left.map((w) => w.number) : null };
}
