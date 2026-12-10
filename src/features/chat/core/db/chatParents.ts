// 子チャットと親のつながり（親から外す・聞いた記録の付け替え）。chats の表の店（chats.ts）の中で使う
import type { DatabaseSync } from "node:sqlite";
import type { Chat } from "@shared/chat/types";
import type { Notify } from "@/foundation/core/db/common";

export function createChatParents(db: DatabaseSync, onChange: Notify, get: (id: number) => Chat | undefined, republishFamily: (id: number) => void) {
  return {
    /**
     * 子チャットを親から外す（parentId が null なら親のないチャットにして groupId のグループへ、先祖の ID ならその子に）。親のどの発言から聞いたか
     * （parent_event_id）は parentEventId に替え（先祖の子に上げるときの、上げた先の記録。親のないチャットにするなら null）、
     * 「親と一緒にアーカイブした」印を消す（アーカイブ済みならそのまま。親を戻しても一緒には戻らない）。子孫の親子のつながりはそのまま。
     * 確かめ（先祖か・グループ・作業中）は呼ぶ側（childChats の detach.ts）。最後に動いた時刻は進めない。
     * 親から引き継ぐタスクが変わるので、子孫も知らせ直す
     */
    detach(id: number, parentId: number | null, groupId: number | null, parentEventId: number | null = null): Chat {
      db.prepare("UPDATE chats SET parent_chat_id = ?, parent_event_id = ?, archived_with_parent = 0, group_id = ? WHERE id = ?").run(parentId, parentId === null ? null : parentEventId, parentId === null ? groupId : null, id);
      republishFamily(id);
      return get(id)!;
    },
    /** 親の直接の子チャットのうち、ゴミ箱にあるもの（親の流れに「削除しました · 戻す」を出す。trash_id は戻すときのゴミ箱の行） */
    trashedChildren(parentId: number): { chat_id: number; title: string; parent_event_id: number | null; trash_id: string }[] {
      return db
        .prepare("SELECT id AS chat_id, title, parent_event_id, trashed_with AS trash_id FROM chats WHERE parent_chat_id = ? AND trashed_at IS NOT NULL AND trashed_with IS NOT NULL ORDER BY id")
        .all(parentId) as { chat_id: number; title: string; parent_event_id: number | null; trash_id: string }[];
    },
    /**
     * 親の記録を fromEventId から後ろ消した（巻き戻し）あと、消えた記録から聞いた子チャットの聞いた記録を toEventId に付け替える
     * （流れの中の置き場をなくさないため。ゴミ箱の子も、戻したときのために付け替える。知らせるのはふだんのチャットだけ）
     */
    reanchorChildren(parentId: number, fromEventId: number, toEventId: number): void {
      const rows = db.prepare("SELECT id FROM chats WHERE parent_chat_id = ? AND parent_event_id >= ?").all(parentId, fromEventId) as { id: number }[];
      if (rows.length === 0) return;
      db.prepare("UPDATE chats SET parent_event_id = ? WHERE parent_chat_id = ? AND parent_event_id >= ?").run(toEventId, parentId, fromEventId);
      for (const { id } of rows) {
        const chat = get(id);
        if (chat) onChange({ type: "chat", chat });
      }
    },
  };
}
