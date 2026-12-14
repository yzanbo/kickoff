import type { DatabaseSync } from "node:sqlite";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { visualIdLine } from "@shared/chat/visualEvent";

const nonEmptyTitle = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * 指定した図の ID がこのチャットに存在するか、および現時点での確定題名を引く。
 * コア記録の visual（show / update）を優先し、show がなければ過去チャットの tool_result + tool_use から互換解決する
 */
export function findVisualTitle(db: DatabaseSync, chatId: number, visualId: string): { exists: boolean; title: string | null } {
  const newRows = db
    .prepare(
      `SELECT id, json_extract(data, '$.action') AS action, json_extract(data, '$.visual_id') AS visual_id, json_extract(data, '$.title') AS title
       FROM chat_events INDEXED BY idx_chat_events_meta
       WHERE chat_id = ? AND type = 'visual'
       ORDER BY id`,
    )
    .all(chatId) as { id: number; action: unknown; visual_id: unknown; title: unknown }[];

  let hasNewShow = false;
  let newTitle: string | null = null;
  const newUpdates: { id: number; title: string | null }[] = [];

  for (const r of newRows) {
    if (r.visual_id !== visualId) continue;
    if (r.action === "show") {
      hasNewShow = true;
      newTitle = nonEmptyTitle(r.title);
    } else if (r.action === "update") {
      const title = nonEmptyTitle(r.title);
      if (hasNewShow) newTitle = title ?? newTitle;
      else newUpdates.push({ id: r.id, title });
    }
  }
  if (hasNewShow) return { exists: true, title: newTitle };

  // 過去チャットの旧記録（tool_use + tool_result）から存在と題名を引く
  const resultRows = db
    .prepare(
      `SELECT json_extract(data, '$.tool_use_id') AS tool_use_id
       FROM chat_events INDEXED BY idx_chat_events_meta
       WHERE chat_id = ? AND type = 'tool_result' AND json_extract(data, '$.is_error') = 0
         AND instr(json_extract(data, '$.content'), ?) > 0
       ORDER BY id`,
    )
    .all(chatId, visualIdLine(visualId)) as { tool_use_id: unknown }[];

  const callIds = [...new Set(resultRows.map((r) => r.tool_use_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
  if (callIds.length === 0) return { exists: false, title: null };

  const useRows: { id: number; name: unknown; input: unknown }[] = [];
  for (let i = 0; i < callIds.length; i += 500) {
    const chunk = callIds.slice(i, i + 500);
    useRows.push(
      ...(db
        .prepare(
          `SELECT id, json_extract(data, '$.name') AS name, json_extract(data, '$.input') AS input
           FROM chat_events INDEXED BY idx_chat_events_meta
           WHERE chat_id = ? AND type = 'tool_use' AND json_extract(data, '$.id') IN (${chunk.map(() => "?").join(", ")})
           ORDER BY id`,
        )
        .all(chatId, ...chunk) as { id: number; name: unknown; input: unknown }[]),
    );
  }
  useRows.sort((a, b) => a.id - b.id);

  let hasOldShow = false;
  let oldTitle: string | null = null;
  let lastOldId = 0;
  for (const row of useRows) {
    if (row.name !== AI_SHOW_VISUAL_TOOL && row.name !== AI_UPDATE_VISUAL_TOOL) continue;
    let parsed: Record<string, unknown> = {};
    if (typeof row.input === "string") {
      try {
        const obj = JSON.parse(row.input) as unknown;
        if (obj && typeof obj === "object") parsed = obj as Record<string, unknown>;
      } catch {
        parsed = {};
      }
    }
    const title = nonEmptyTitle(parsed.title);
    if (row.name === AI_SHOW_VISUAL_TOOL) {
      hasOldShow = true;
      oldTitle = title;
      lastOldId = row.id;
    } else if (hasOldShow) {
      if (title !== null) oldTitle = title;
      lastOldId = row.id;
    }
  }
  if (!hasOldShow) return { exists: false, title: null };

  for (const upd of newUpdates) {
    if (upd.id > lastOldId && upd.title !== null) oldTitle = upd.title;
  }
  return { exists: true, title: oldTitle };
}
