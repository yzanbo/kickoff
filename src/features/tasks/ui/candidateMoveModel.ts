// タスク候補（候補の .md・中のフォルダ）が動いた・なくなったことの読み取り。一覧の店・フォルダの開閉の覚え・検索の結果を、同じ 1 つの形で直す。
// 画面での名前の変更・ノートの一覧・AI・Finder のどれで動いても、ノートの知らせ notes で届く
import { remapPrefix } from "@shared/foundation/path";
import { areaOrNotes } from "@shared/notes/areas";
import { candidateRelOf } from "@shared/tasks/names";
import type { ServerEvent } from "@/foundation/ui/api/events";

/** 動いた候補かフォルダ（from・to はタスク候補のフォルダからの相対。to が null なら、タスク候補からなくなった = ゴミ箱・タスク化・ほかの置き場へ） */
export interface CandidateMove {
  projectId: number;
  from: string;
  to: string | null;
  /** 行き先のプロジェクト（to が null なら意味を持たない） */
  toProjectId: number;
}

/**
 * ノートの知らせから読む（タスク候補の中のものが動いた・ゴミ箱に入ったのでなければ null）。タスク候補のフォルダそのもの（""）が動いたときも null
 * （中のすべてが変わるので、一覧の取り直しに任せる）。外から入ってきたものは from がないので、これも取り直しで出る
 */
export function candidateMoveOf(e: Omit<ServerEvent<"notes">, "type">): CandidateMove | null {
  if (areaOrNotes(e.area) !== "notes") return null;
  const from = candidateRelOf(e.trashed ?? e.moved?.from ?? "");
  if (!from) return null;
  const { moved } = e;
  if (e.trashed !== undefined || !moved) return { projectId: e.project_id, from, to: null, toProjectId: e.project_id };
  const to = areaOrNotes(moved.to_area) === "notes" ? candidateRelOf(moved.to) : null;
  return { projectId: e.project_id, from, to: to || null, toProjectId: moved.to_project_id };
}

/** そのプロジェクトの中での行き先（ほかのプロジェクトへ動いたなら null = なくなった） */
export const moveTargetIn = (move: CandidateMove, projectId: number): string | null => (move.toProjectId === projectId ? move.to : null);

/** 検索の結果の候補のパスを、動いたあとのパスにする（探し直した結果が届くまで、名前を変えた行が消えないように。なくなったものは一覧の側で外れるので、そのまま） */
export function remapFoundPaths(paths: readonly string[], projectId: number, moves: readonly CandidateMove[]): string[] {
  return moves.reduce<string[]>(
    (list, move) => {
      const to = move.projectId === projectId ? moveTargetIn(move, projectId) : null;
      return to === null ? list : list.map((path) => remapPrefix(path, move.from, to));
    },
    [...paths],
  );
}
