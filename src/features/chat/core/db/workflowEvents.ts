import type { DatabaseSync } from "node:sqlite";
import type { ChatEventOf } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import type { Notify } from "@/foundation/core/db/common";
import type { LogRevisions } from "./logRevisions";

/** 記録 workflow（ワークフロー 1 回の様子）の書き換えと、始めた呼び出しの引数。様子を読むのは events の list */
export function createWorkflowEvents(db: DatabaseSync, onChange: Notify, getChat: (id: number) => Chat | undefined, revisions: LogRevisions) {
  return {
    /** Workflow ツールの呼び出しに渡した args（JSON の文。渡していない・その呼び出しがなければ null） */
    workflowArgs(chatId: number, toolUseId: string): string | null {
      const row = db
        .prepare("SELECT data -> '$.input.args' AS args FROM chat_events INDEXED BY idx_chat_events_meta WHERE chat_id = ? AND type = 'tool_use' AND json_extract(data, '$.id') = ?")
        .get(chatId, toolUseId) as { args: string | null } | undefined;
      return row?.args ?? null;
    },
    /** 様子を丸ごと書き換え、索引の覚えと画面に知らせる（巻き戻しなどでその記録がなければ何もしない） */
    updateWorkflow(chatId: number, eventId: number, run: WorkflowRunData): void {
      const res = db.prepare("UPDATE chat_events SET data = ? WHERE id = ? AND chat_id = ? AND type = 'workflow'").run(JSON.stringify(run), eventId, chatId);
      const chat = getChat(chatId);
      if (res.changes === 0 || !chat) return;
      const { created_at } = db.prepare("SELECT created_at FROM chat_events WHERE id = ?").get(eventId) as { created_at: string };
      const event: ChatEventOf<"workflow"> = { id: eventId, chat_id: chatId, type: "workflow", data: run, created_at };
      revisions.changed(chatId, event);
      onChange({ type: "chat_event", project_id: chat.project_id, event });
    },
  };
}
