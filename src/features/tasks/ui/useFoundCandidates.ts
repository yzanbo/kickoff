import { useState } from "react";
import type { TaskSearchResult } from "@shared/tasks/types";
import { useServerEvent } from "@/foundation/ui/api/events";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { candidateMoveOf, remapFoundPaths, type CandidateMove } from "./candidateMoveModel";

/**
 * 検索の結果の、動いた候補のパスの付け替え。一覧の店は知らせですぐ直るが、検索の結果は探し直しが届くまで前のパスのままで、そのままでは名前を変えた行が消える。
 * 覚えるのはいま出している結果に対してだけで、新しい結果が届いたら捨てる（新しい結果には、動いたあとのパスが入っている）
 */
export function useFoundCandidates(projectId: number, result: TaskSearchResult | null) {
  const [seen, setSeen] = useState<{ result: TaskSearchResult | null; moves: readonly CandidateMove[] }>({ result: null, moves: [] });
  const moves = seen.result === result ? seen.moves : [];
  const latest = useLatest(result);
  // 名前を変える応答を待つ間に新しい結果が届いていることがあるので、いまの結果に足す
  const follow = (move: CandidateMove) => {
    const now = latest.current;
    if (now !== null) setSeen((s) => ({ result: now, moves: s.result === now ? [...s.moves, move] : [move] }));
  };
  useServerEvent("notes", (e) => {
    const move = candidateMoveOf(e);
    if (move) follow(move);
  });
  return {
    /** 名前を変えた応答で付け替える（知らせが先に届いていてもよい） */
    follow,
    hits: result && (moves.length > 0 ? { ...result, candidates: remapFoundPaths(result.candidates, projectId, moves) } : result),
  };
}
