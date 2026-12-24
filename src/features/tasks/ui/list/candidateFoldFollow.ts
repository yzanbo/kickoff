// タスク候補のフォルダの名前が変わった・なくなったときの、開閉の覚え（ui:fold）の付け替え。覚えは全部のウィンドウで 1 つだが、一覧はウィンドウごとに
// 同じ知らせで直るので（stores.ts の boardStore）、どのウィンドウでも一緒に付け替える（1 つに任せると、ほかのウィンドウで閉じてあったフォルダが一瞬開く）
import { useServerEvent } from "@/foundation/ui/api/events";
import { remapFolds } from "@/foundation/ui/hooks/useFold";
import type { AppHost } from "@/foundation/ui/shell/points";
import { candidateMoveOf, type CandidateMove } from "@/features/tasks/ui/candidateMoveModel";
import { movedFoldKey } from "./foldModel";

/** 開閉の覚えを付け替える（同じ動きで何度呼んでもよい。2 回目は前のキーがもうない） */
export const followCandidateFolds = (move: CandidateMove): void => remapFolds("tasks", (key) => movedFoldKey(key, move));

export const candidateFoldHost: AppHost = {
  id: "tasks.candidateFolds",
  windows: "both",
  useEffect: () =>
    useServerEvent("notes", (e) => {
      const move = candidateMoveOf(e);
      if (move) followCandidateFolds(move);
    }),
};
