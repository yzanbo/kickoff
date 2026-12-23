// 定型文の取り決め（一覧は 1 つ。プロジェクトごとに絞るのは画面）。ルートは src/features/snippets/core/routes.ts
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { NewSnippetBody, Snippet, SnippetInGroup, SnippetPatch } from "./types";

export const snippetContract = {
  /** すべての定型文（範囲のプロジェクトがみなゴミ箱にあるものは出さない。範囲にはゴミ箱のプロジェクトを出さない） */
  "GET /api/snippets": route<never, Snippet[]>(),
  /** プロジェクトのグループを範囲に選んでいる定型文（グループを消す前の確かめに出す） */
  "GET /api/snippets/in-group/:groupId": route<never, SnippetInGroup[]>(),
  /** 作る（範囲のプロジェクトがなければ 404。もうないグループは外し、範囲が空なら 400） */
  "POST /api/snippets": route<NewSnippetBody, Snippet>({ status: 201 }),
  /** ids の順に並べ直す（書いていないものは後ろに続ける。並べたあとのすべて） */
  "PUT /api/snippets/order": route<{ ids: number[] }, Snippet[]>(),
  /** 書いた項目だけ変える（範囲は丸ごと置き換える。ゴミ箱のプロジェクトは範囲に残し、もうないプロジェクト・グループは外す。変えたあとの定型文） */
  "PATCH /api/snippets/:snippetId": route<SnippetPatch, Snippet>(),
  /** 消す */
  "DELETE /api/snippets/:snippetId": empty(),
} as const satisfies Contract;
