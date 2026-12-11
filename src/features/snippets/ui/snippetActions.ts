// 定型文の操作（作る・変える・並べ替える・消す）。応答はすぐ店に入れ、知らせを待たずに画面をそろえる
import type { NewSnippetBody, Snippet, SnippetPatch } from "@shared/snippets/types";
import { placeWithin, snippetLabel } from "@shared/snippets/snippets";
import { reduceSnippets, snippetsStore } from "@/features/snippets/ui/store";
import { confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { reduceBy } from "@/foundation/ui/store";
import { snippetsApi } from "./api";

export async function createSnippet(body: NewSnippetBody): Promise<Snippet> {
  const snippet = await snippetsApi("POST /api/snippets", { body });
  snippetsStore.update((list) => reduceBy(reduceSnippets, list, { type: "snippet", snippet }));
  return snippet;
}

export async function updateSnippet(id: number, patch: SnippetPatch): Promise<Snippet> {
  const snippet = await snippetsApi("PATCH /api/snippets/:snippetId", { params: { snippetId: id }, body: patch });
  snippetsStore.update((list) => reduceBy(reduceSnippets, list, { type: "snippet", snippet }));
  return snippet;
}

/**
 * 見えている定型文（定型文の列・管理の一覧に出ているもの）を next の順にする（定型文の列のドラッグ・管理の ↑↓ で同じ）。
 * 見えていないものの位置は変えない（placeWithin）。next が null（動かせなかった）なら何もしない。失敗は知らせる
 */
export function reorderShown(next: readonly number[] | null) {
  if (!next) return;
  const ids = placeWithin(
    (snippetsStore.get().data ?? []).map((s) => s.id),
    next,
  );
  void snippetsApi("PUT /api/snippets/order", { body: { ids } })
    .then((list) => snippetsStore.set(list))
    .catch(reportFailure("並べ替えられませんでした"));
}

/** 確かめてから消す（消したら true） */
export async function confirmDeleteSnippet(snippet: Snippet): Promise<boolean> {
  const ok = await confirm({
    title: `定型文「${snippetLabel(snippet)}」を削除しますか？`,
    message: snippet.scope.all_projects ? "すべてのプロジェクトの定型文なので、どのプロジェクト（共通のチャットも）の定型文の列からも消えます。" : undefined,
    confirmLabel: "削除",
    danger: true,
  });
  if (!ok) return false;
  await snippetsApi("DELETE /api/snippets/:snippetId", { params: { snippetId: snippet.id } });
  snippetsStore.update((list) => reduceBy(reduceSnippets, list, { type: "snippet_deleted", id: snippet.id }));
  return true;
}
