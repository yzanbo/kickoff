// 定型文の SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { Snippet, SnippetFormRequest } from "./types";

export const snippetEvents = {
  /** 作った・変えた・並べ替えた（並べ替えはすべての定型文を 1 件ずつ）。プロジェクトを消したときに範囲から外れたものは、画面が project_deleted で外す */
  snippet: event<{ snippet: Snippet }>(),
  snippet_deleted: event<{ id: number }>(),
  /** チャットの AI が、定型文の編集欄に入れて開くよう頼んだ（kickoff_chat の add_snippet。Mac のアプリのメインのウィンドウだけが受けて開く。保存は利用者） */
  snippet_form: event<{ request: SnippetFormRequest }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof snippetEvents> {}
}
