import type { DatabaseSync } from "node:sqlite";
import type { ReturnedDraft, ReturnedDraftBody } from "@shared/chat/returnedDraft";
import { NOW } from "@/foundation/core/db/db";
import type { Notify } from "@/foundation/core/db/common";

const COLUMNS = "id, project_id, chat_id, body";
/** 渡してよいもの（ゴミ箱に入れたチャットへ戻すものは、チャットを戻すまで渡さない。渡すと、消えたチャットの書きかけとして片付けられる） */
const READY = "(chat_id IS NULL OR EXISTS (SELECT 1 FROM chats c WHERE c.id = chat_returned_drafts.chat_id AND c.trashed_at IS NULL))";

/** 取りやめた予約の、画面へ戻す文（chat_returned_drafts の表）。画面が開いていない間も残し、受け取ったウィンドウに 1 回だけ渡す */
export function createReturnedDraftStore(db: DatabaseSync, onChange: Notify) {
  const fromRow = (row: unknown): ReturnedDraft => {
    const { id, project_id, chat_id, body } = row as Omit<ReturnedDraft, "body"> & { body: string };
    return { id, project_id, chat_id, body: JSON.parse(body) as ReturnedDraftBody };
  };
  /** 削除の途中のチャット（まだゴミ箱に入っていないが、すぐ入る） */
  const removing = new Set<number>();
  const heldBack = (chatId: number | null) => chatId !== null && removing.has(chatId);
  const list = (): ReturnedDraft[] => db.prepare(`SELECT ${COLUMNS} FROM chat_returned_drafts WHERE ${READY} ORDER BY id`).all().map(fromRow).filter((d) => !heldBack(d.chat_id));
  /** そのチャットの入力欄へ戻す、残っているものを知らせる（ゴミ箱から戻した・削除できなかったとき） */
  const announce = (chatIds: readonly number[]): void => {
    for (const draft of list()) if (draft.chat_id !== null && chatIds.includes(draft.chat_id)) onChange({ type: "returned_draft", draft });
  };
  return {
    add({ project_id, chat_id, body }: Omit<ReturnedDraft, "id">): ReturnedDraft {
      const draft = fromRow(db.prepare(`INSERT INTO chat_returned_drafts (project_id, chat_id, body, created_at) VALUES (?, ?, ?, ${NOW}) RETURNING ${COLUMNS}`).get(project_id, chat_id, JSON.stringify(body)));
      if (!heldBack(chat_id)) onChange({ type: "returned_draft", draft });
      return draft;
    },
    /** 残っているもの（ゴミ箱に入れたチャットへ戻すものは、チャットを戻すまで出さない） */
    list,
    announce,
    /** 受け取る（消して返す。もうない・まだ渡せなければ null） */
    take(id: number): ReturnedDraft | null {
      if (!list().some((d) => d.id === id)) return null;
      return fromRow(db.prepare(`DELETE FROM chat_returned_drafts WHERE id = ? RETURNING ${COLUMNS}`).get(id));
    },
    /**
     * 予約を取りやめてからチャットを削除する間、そのチャットの入力欄へ戻す文を渡さず、行だけを残す（渡すと、すぐ消えるチャットに書かれて失われる）。
     * 削除できずに残ったチャットの分は、終わったときに知らせる
     */
    async whileRemoving<T>(chatIds: readonly number[], run: () => Promise<T>): Promise<T> {
      for (const id of chatIds) removing.add(id);
      try {
        return await run();
      } finally {
        for (const id of chatIds) removing.delete(id);
        announce(chatIds);
      }
    },
  };
}
