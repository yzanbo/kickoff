// DB クライアントの外（Docker の画面の「DB で開く」・全 DB の左の行の右クリック）から、開いた DB クライアントに頼むこと
// （接続を選ぶ・取り込みの案を選んで取り込みの画面を開く・接続の SQL / ER 図 / 手順ノートのタブを開く・⌘K で選んだテーブルのタブを開く）。
// DB クライアントは開いたときに読む（React.lazy）ので、まだ描いていなければ置き場所ごとに頼んだ順に預け、描いたときに順に受け取る
// （全 DB は接続を選ぶ頼みのすぐ後にタブを開く頼みを続けるので、後の頼みで前のものを消さない）
import { useEffect, useEffectEvent } from "react";
import type { DbConnection, DbImportCandidate, DbObjectKind, DbObjectPath } from "@shared/database/types";

export type DbClientRequest =
  | { kind: "focus"; connectionId: number }
  | { kind: "import"; candidate: DbImportCandidate }
  | { kind: "sql"; connection: DbConnection }
  | { kind: "er"; connection: DbConnection; path: DbObjectPath; focus: string | null }
  | { kind: "note"; connection: DbConnection }
  /** 接続は ID だけで頼む（⌘K の頼みは、開いた DB クライアントが接続の一覧を読み終える前にも届く） */
  | { kind: "table"; connectionId: number; path: DbObjectPath; name: string; object: DbObjectKind }
  /** 新しい SQL のタブに sql を入れて開く（AI の open_sql・ツールの行の「SQL のタブで開く」。接続の一覧が届く前にも届く） */
  | { kind: "sqlDraft"; connectionId: number; sql: string };

const pending = new Map<string, DbClientRequest[]>();
const listeners = new Map<string, (request: DbClientRequest) => void>();

/** 置き場所（surfaceKey）の DB クライアントに頼む（描いていればすぐ、まだなら描いたときに） */
export function requestDbClient(surfaceKey: string, request: DbClientRequest): void {
  const listener = listeners.get(surfaceKey);
  if (listener) listener(request);
  else pending.set(surfaceKey, [...(pending.get(surfaceKey) ?? []), request]);
}

/** surfaceKey の DB クライアントが頼みを受ける（預けてあったものも受け取る） */
export function useDbClientRequests(surfaceKey: string, onRequest: (request: DbClientRequest) => void): void {
  const handler = useEffectEvent(onRequest);
  useEffect(() => {
    const listener = (request: DbClientRequest) => handler(request);
    listeners.set(surfaceKey, listener);
    const waiting = pending.get(surfaceKey) ?? [];
    pending.delete(surfaceKey);
    for (const request of waiting) listener(request);
    return () => {
      if (listeners.get(surfaceKey) === listener) listeners.delete(surfaceKey);
    };
  }, [surfaceKey]);
}
