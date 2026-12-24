import { useEffect, useState } from "react";
import type { TaskWait } from "@shared/tasks/waits";

/** 待ちを読む店の様子（data の undefined = まだ読めていない） */
export interface WaitsRead {
  data: unknown;
  loading: boolean;
  error: string | undefined;
}

/**
 * もうないと確かめた待ちの ID（wanted のうち）。いまの中身（now）を読めたときだけ、ないものを足す。読み直している間と失敗したあとの now は
 * 古いことがあるので足さないが、前に確かめた分は残す（ID は使い回さず、なくなった待ちは戻らないため）。変わらなければ同じ配列を返す
 */
export function lostWaitsOf(lost: readonly number[], wanted: readonly number[], now: readonly TaskWait[], settled: boolean): readonly number[] {
  const next = wanted.filter((id) => !now.some((w) => w.id === id) && (settled || lost.includes(id)));
  return next.length === lost.length && next.every((id, i) => id === lost[i]) ? lost : next;
}

/** lostWaitsOf を、出している間覚える */
export function useLostWaits(wanted: readonly number[], now: readonly TaskWait[], { data, loading, error }: WaitsRead): readonly number[] {
  // 店の読み直しは描いたあとの effect で始まるので、最初の描画の中身は、読み込み中でなくても古いことがある
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [lost, setLost] = useState<readonly number[]>([]);
  const next = lostWaitsOf(lost, wanted, now, ready && data !== undefined && !loading && error === undefined);
  if (next !== lost) setLost(next);
  return next;
}
