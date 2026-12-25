import type { DatabaseSync } from "node:sqlite";
import type { ReturnedDraft, ReturnedDraftBody } from "@shared/chat/returnedDraft";
import { NOW } from "@/foundation/core/db/db";
import type { Notify } from "@/foundation/core/db/common";

const COLUMNS = "id, project_id, chat_id, body";

/** 取りやめた予約の、画面へ戻す文（chat_returned_drafts の表）。画面が開いていない間も残し、受け取ったウィンドウに 1 回だけ渡す */
export function createReturnedDraftStore(db: DatabaseSync, onChange: Notify) {
  const fromRow = (row: unknown): ReturnedDraft => {
    const { id, project_id, chat_id, body } = row as Omit<ReturnedDraft, "body"> & { body: string };
    return { id, project_id, chat_id, body: JSON.parse(body) as ReturnedDraftBody };
  };
  return {
    add({ project_id, chat_id, body }: Omit<ReturnedDraft, "id">): ReturnedDraft {
      const draft = fromRow(db.prepare(`INSERT INTO chat_returned_drafts (project_id, chat_id, body, created_at) VALUES (?, ?, ?, ${NOW}) RETURNING ${COLUMNS}`).get(project_id, chat_id, JSON.stringify(body)));
      onChange({ type: "returned_draft", draft });
      return draft;
    },
    /** 残っているもの（ゴミ箱に入れたチャットへ戻すものは、チャットを戻すまで出さない） */
    list: (): ReturnedDraft[] => db.prepare(`SELECT ${COLUMNS} FROM chat_returned_drafts d WHERE chat_id IS NULL OR EXISTS (SELECT 1 FROM chats c WHERE c.id = d.chat_id AND c.trashed_at IS NULL) ORDER BY id`).all().map(fromRow),
    /** 受け取る（消して返す。もうなければ null） */
    take(id: number): ReturnedDraft | null {
      const row = db.prepare(`DELETE FROM chat_returned_drafts WHERE id = ? RETURNING ${COLUMNS}`).get(id);
      return row ? fromRow(row) : null;
    },
  };
}
