import { useEffect, useState } from "react";
import type { TaskWait } from "@shared/tasks/waits";

/** 待ちを読む店の様子（data の undefined = まだ読めていない） */
export interface WaitsRead {
  data: unknown;
  loading: boolean;
  error: string | undefined;
}

/**
 * いまの中身を信じてよいか（読めていて、読み直し中でも失敗のあとでもない）。店の読み直しは描いたあとの effect で始まるので、
 * 最初の描画（first）の中身は、読み込み中でなくても古いことがある
 */
export const isSettled = ({ data, loading, error }: WaitsRead, first: boolean): boolean => !first && data !== undefined && !loading && error === undefined;

/**
 * もうないと確かめた待ちの ID（wanted のうち）。いまの中身（now）を信じてよいとき（settled = isSettled）だけ、ないものを足す。読み直している間と失敗したあとの now は
 * 古いことがあるので足さないが、前に確かめた分は残す（ID は使い回さず、なくなった待ちは戻らないため）。変わらなければ同じ配列を返す
 */
export function lostWaitsOf(lost: readonly number[], wanted: readonly number[], now: readonly TaskWait[], settled: boolean): readonly number[] {
  const next = wanted.filter((id) => !now.some((w) => w.id === id) && (settled || lost.includes(id)));
  return next.length === lost.length && next.every((id, i) => id === lost[i]) ? lost : next;
}

/** lostWaitsOf を、出している間覚える */
export function useLostWaits(wanted: readonly number[], now: readonly TaskWait[], read: WaitsRead): readonly number[] {
  const [first, setFirst] = useState(true);
  // 残す: 店は effect で読み直しを始めるので、初めに描いたときの答えは読み直す前のもの。始めたあとの答えと見分ける印
  useEffect(() => setFirst(false), []);
  const [lost, setLost] = useState<readonly number[]>([]);
  const next = lostWaitsOf(lost, wanted, now, isSettled(read, first));
  if (next !== lost) setLost(next);
  return next;
}
