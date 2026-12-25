// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import type { PathMoves, TextMoves } from "@shared/foundation/pathMoves";
import type { Attachment, QueuedMessage } from "@shared/chat/types";
import { createOutboxStore } from "./db/outbox";

/** ノートのチャットのつながり（ゴミ箱のチャットも）と、送信待ちに添えたノート */
export function moveChatPaths(db: DatabaseSync, moves: PathMoves): void {
  const update = db.prepare("UPDATE chats SET note_path = ? WHERE id = ?");
  const outboxes = createOutboxStore(db);
  for (const projectId of moves.projectIds) {
    const moved = (path: string) => moves.rel("notes", projectId, path);
    for (const row of db.prepare("SELECT id, note_path FROM chats WHERE project_id = ? AND note_path IS NOT NULL").all(projectId) as { id: number; note_path: string }[]) {
      const to = moved(row.note_path);
      if (to !== row.note_path) update.run(to, row.id);
    }
    const attachment = (a: Attachment): Attachment => (a.kind === "note" ? { ...a, note: moved(a.note) } : a);
    const message = (m: QueuedMessage): QueuedMessage => (m.attachments.some((a) => a.kind === "note") ? { ...m, attachments: m.attachments.map(attachment) } : m);
    for (const { id } of db.prepare("SELECT id FROM chats WHERE project_id = ? AND id IN (SELECT chat_id FROM chat_outbox)").all(projectId) as { id: number }[]) {
      const box = outboxes.get(id);
      if (box) outboxes.save(id, { ...box, now: box.now.map(message), later: box.later.map(message) });
    }
  }
}

/** ノートのフォルダのすぐ下のフォルダ roots の中のノートに、つながったチャットがあるか */
export const hasChatsIn = (db: DatabaseSync, projectId: number, roots: readonly string[]): boolean =>
  (db.prepare("SELECT note_path FROM chats WHERE project_id = ? AND note_path IS NOT NULL").all(projectId) as { note_path: string }[]).some((row) => roots.includes(row.note_path.split("/")[0].normalize("NFC")));

/** 送信待ちの文（gate の付いた行は、タスクの頼むボタンなどが作った頼む文）。過去の会話は変えない */
export function rewriteChatTexts(db: DatabaseSync, moves: TextMoves): void {
  const outboxes = createOutboxStore(db);
  for (const { id, project_id: projectId } of db.prepare("SELECT id, project_id FROM chats WHERE id IN (SELECT chat_id FROM chat_outbox)").all() as { id: number; project_id: number }[]) {
    const box = outboxes.get(id);
    if (!box) continue;
    const message = (m: QueuedMessage): QueuedMessage => ({ ...m, text: m.gate ? moves.prompt(projectId, m.text) : moves.text(projectId, m.text) });
    outboxes.save(id, { ...box, now: box.now.map(message), later: box.later.map(message) });
  }
}
