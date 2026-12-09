// ノートのチャットとノートの場所（note_path）。chats の表の店（chats.ts）の中で使う
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { Chat } from "@shared/chat/types";
import { pathOrInside } from "@/foundation/core/db/common";

/** republishFamily: 自分と子孫を知らせ直す（ノートの場所で決まるタスクを、子孫も親から引き継ぐため） */
export function createChatNotes(db: DatabaseSync, toChat: (row: Record<string, SQLOutputValue>) => Chat, republishFamily: (id: number) => void) {
  const noteChats = (projectId: number, notePath: string): Chat[] => {
    const inside = pathOrInside("note_path", notePath);
    return db.prepare(`SELECT * FROM chats WHERE project_id = ? AND trashed_at IS NULL AND ${inside.sql} ORDER BY id DESC`).all(projectId, ...inside.values).map(toChat);
  };
  return {
    /** ノートのチャット（そのノート、フォルダならその中のノートのもの。アーカイブ済みも含む。新しい順） */
    noteChats,
    /** ノートの名前を変えた・動かしたとき、ノートのチャットの note_path を付け替える（フォルダなら中のノートのものも。並び順は変えない） */
    remapNotePath(projectId: number, from: string, to: string) {
      for (const chat of noteChats(projectId, from)) {
        const next = chat.note_path === from ? to : `${to}${chat.note_path!.slice(from.length)}`;
        db.prepare("UPDATE chats SET note_path = ? WHERE id = ?").run(next, chat.id);
        republishFamily(chat.id);
      }
    },
    /** ノートのチャットのノートを指し直す（ノートをほかのプロジェクトへ動かし、チャットも移したとき。null はノートとのつながりを外す = ふつうのチャット。並び順は変えない） */
    setNotePath(id: number, notePath: string | null): void {
      db.prepare("UPDATE chats SET note_path = ? WHERE id = ?").run(notePath, id);
      republishFamily(id);
    },
  };
}
