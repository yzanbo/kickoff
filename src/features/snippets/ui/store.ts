// 定型文の一覧（すべての画面で 1 つ。チャット欄の中の定型文の列・設定で同じもの）。使い始めたときに 1 回読み、作る・変える・並べ替える・消すはサーバーの知らせで直す。
// プロジェクトを消しても・ゴミ箱に入れても範囲からは外さない（知らせは両方 project_deleted で見分けられず、ゴミ箱から戻したときに範囲が消えていないように）。
// 一覧にないプロジェクトはバッジ・定型文の列に出さないだけで、保存のときにコアがもうないものを外す
import type { Snippet } from "@shared/snippets/types";
import type { ReduceTable } from "@/foundation/ui/store";
import { bySnippetPosition, snippetsFor } from "@shared/snippets/snippets";
import { createStore } from "@/foundation/ui/store/createStore";
import { useStore } from "@/foundation/ui/store/useStore";
import { useProjects } from "@/features/projects/ui";
import { snippetsApi } from "@/features/snippets/ui/api";

/** 読み込み中の空の一覧（描くたびに作らない。書き換えない） */
const NO_SNIPPETS: Snippet[] = Object.freeze([]) as unknown as Snippet[];

/** 知らせで一覧を直す（作った・変えたものは並び順の位置へ。関係なければ同じ一覧） */
export const reduceSnippets: ReduceTable<Snippet[]> = {
  snippet: (list, event) => [...list.filter((s) => s.id !== event.snippet.id), event.snippet].sort(bySnippetPosition),
  snippet_deleted: (list, event) => (list.some((s) => s.id === event.id) ? list.filter((s) => s.id !== event.id) : list),
};

/** 操作の応答（作った・変えた定型文、並べ替えたあとの一覧）は set / update で入れ、知らせを待たずに画面をそろえる */
export const snippetsStore = createStore<Snippet[]>({
  load: () => snippetsApi("GET /api/snippets"),
  reduce: reduceSnippets,
});

/** すべての定型文（読み込み中は空） */
export const useAllSnippets = (): Snippet[] => useStore(snippetsStore).data ?? NO_SNIPPETS;

/**
 * そのプロジェクトで使える定型文（すべてのプロジェクト・選んだプロジェクト・そのプロジェクトの入っているグループのどれかに当たるもの）。
 * null（アプリの設定）ならすべて
 */
export function useProjectSnippets(projectId: number | null): Snippet[] {
  const all = useAllSnippets();
  const { projectsById } = useProjects();
  return projectId === null ? all : snippetsFor(all, { id: projectId, group_id: projectsById.get(projectId)?.group_id ?? null });
}
