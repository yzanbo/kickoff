// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import type { PathMoves, TextMoves } from "@shared/foundation/pathMoves";
import type { ReturnedDraftBody } from "@shared/chat/returnedDraft";
import type { Attachment, QueuedMessage, QueueGateMeta } from "@shared/chat/types";
import { createOutboxStore } from "./db/outbox";

/** 取りやめて画面へ戻すのを待つ文（chat_returned_drafts）を直す */
function editReturned(db: DatabaseSync, edit: (projectId: number, body: ReturnedDraftBody) => ReturnedDraftBody): void {
  for (const row of db.prepare("SELECT id, project_id, body FROM chat_returned_drafts").all() as { id: number; project_id: number; body: string }[]) {
    const next = JSON.stringify(edit(row.project_id, JSON.parse(row.body) as ReturnedDraftBody));
    if (next !== row.body) db.prepare("UPDATE chat_returned_drafts SET body = ? WHERE id = ?").run(next, row.id);
  }
}

/** ノートのチャットのつながり（ゴミ箱のチャットも）と、送信待ち・画面へ戻す文に添えたノート */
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
    editReturned(db, (id, body) => (id === projectId ? { ...body, attachments: body.attachments.map(attachment) } : body));
  }
}

/** ノートのフォルダのすぐ下のフォルダ roots の中のノートに、つながったチャットがあるか */
export const hasChatsIn = (db: DatabaseSync, projectId: number, roots: readonly string[]): boolean =>
  (db.prepare("SELECT note_path FROM chats WHERE project_id = ? AND note_path IS NOT NULL").all(projectId) as { note_path: string }[]).some((row) => roots.includes(row.note_path.split("/")[0].normalize("NFC")));

/** 送信待ちと、画面へ戻すのを待つ文（gate の付いた行は、タスクの頼むボタンなどが作った頼む文）。過去の会話は変えない。editGate は、印の中の文を直す関数（印の形は、付けた機能だけが知っている） */
export function rewriteChatTexts(db: DatabaseSync, moves: TextMoves, editGate: (gate: QueueGateMeta, edit: (text: string) => string) => QueueGateMeta): void {
  const outboxes = createOutboxStore(db);
  for (const { id, project_id: projectId } of db.prepare("SELECT id, project_id FROM chats WHERE id IN (SELECT chat_id FROM chat_outbox)").all() as { id: number; project_id: number }[]) {
    const box = outboxes.get(id);
    if (!box) continue;
    const prompt = (text: string) => moves.prompt(projectId, text);
    const message = (m: QueuedMessage): QueuedMessage => (m.gate ? { ...m, text: prompt(m.text), gate: editGate(m.gate, prompt) } : { ...m, text: moves.text(projectId, m.text) });
    outboxes.save(id, { ...box, now: box.now.map(message), later: box.later.map(message) });
  }
  editReturned(db, (projectId, body) => ({ ...body, text: moves.text(projectId, body.text) }));
}
