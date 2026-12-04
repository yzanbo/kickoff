// 全変更の数を集めて持つ（この画面を開いている間だけ）。どこに残っているかを見つける画面なので、開いた欄だけでなく全部のプロジェクトを初めに 1 回で数え、
// そのあとは知らせを受けたプロジェクトだけを数え直す: ブランチの切り替え・コミット・プッシュ（ターミナルでも）・ワークツリーの足し引き（worktrees_changed）・チャットが動いた（ファイルが変わったかもしれない。
// Git の状態の店と同じ知らせ）・ウィンドウに戻った・SSE がつなぎ直した。まとめ方と重ねない決まりは allChangesRefresh.ts
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ProjectChanges } from "@shared/worktrees/types";
import { errorMessage } from "@shared/foundation/errors";
import { realTimers } from "@shared/foundation/time";
import { onServerOpen, useServerEvent } from "@/foundation/ui/api/events";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { worktreesApi } from "@/features/worktrees/ui/api/worktrees";
import { createRefreshQueue } from "./allChangesRefresh";

type RefreshQueue = ReturnType<typeof createRefreshQueue>;

const NO_COUNTS: ReadonlyMap<number, ProjectChanges> = new Map();

export function useAllChanges(projectIds: readonly number[]) {
  const [counts, setCounts] = useState(NO_COUNTS);
  const [error, setError] = useState<string | null>(null);
  // 数え直している最中の回の数（［↻］の回る印）
  const [running, setRunning] = useState(0);
  const key = projectIds.join(",");
  const queue = useRef<RefreshQueue | null>(null);

  // 届いた分を入れ替える（頼んだのに返らなかったプロジェクト = 消した・アーカイブしたものは捨てる）
  // try / finally は React Compiler が最適化できないので、then の形で書く
  const count = useEffectEvent((ids: number[]) => {
    setRunning((n) => n + 1);
    return worktreesApi
      .worktreeChanges(ids)
      .then(
        (res) => {
          setCounts((prev) => {
            const next = new Map(prev);
            for (const id of ids) next.delete(id);
            for (const p of res.projects) next.set(p.project_id, p);
            return next;
          });
          setError(null);
        },
        (e: unknown) => setError(errorMessage(e)),
      )
      .finally(() => setRunning((n) => n - 1));
  });

  // SSE がつなぎ直した（その間の知らせを取りこぼしたかもしれない）
  const reopened = useEffectEvent(() => queue.current?.request(projectIds, 0));
  useEffect(() => {
    const q = createRefreshQueue({ timers: realTimers, run: (ids) => count(ids) });
    queue.current = q;
    const offOpen = onServerOpen(reopened);
    return () => {
      offOpen();
      q.stop();
      queue.current = null;
    };
  }, []);

  // 並ぶプロジェクトが変わったら（初めも）全部をすぐ数える
  useEffect(() => {
    if (key) queue.current?.request(key.split(",").map(Number), 0);
  }, [key]);

  const request = (ids: readonly number[], delay?: number) => queue.current?.request(ids.filter((id) => projectIds.includes(id)), delay);
  useServerEvent(["worktrees_changed", "chat", "chat_event"], (e) => {
    if (e.type === "worktrees_changed") request([e.project_id]);
    else if (e.type === "chat") request([e.chat.project_id]);
    else if (e.event.type === "tool_result") request([e.project_id]);
  });
  // Kickoff の外（エディタ・ターミナル）での変更に追いつく
  useWindowEvent("focus", () => request(projectIds, 0));

  return {
    counts,
    error,
    refreshing: running > 0,
    /** 全部をすぐ数え直す（［↻］） */
    refresh: () => request(projectIds, 0),
    /** そのプロジェクトを数え直す（now: すぐ。ワークツリーを消した・変更の画面で Git の状態が変わった） */
    recount: (projectId: number, now = false) => request([projectId], now ? 0 : undefined),
  };
}
