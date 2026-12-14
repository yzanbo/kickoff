import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { ChatEvent, ChatEventOf } from "@shared/chat/chatEvent";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { visualIdLine } from "@shared/chat/visualEvent";

/** ツールの呼び出しは名前と ID だけにする（過去チャットの図のツールは code だけ除き前の文と題名を残す）。コアの図も code を空にする */
export const EVENT_LIGHT_DATA = `CASE
  WHEN type = 'tool_use' AND json_extract(data, '$.name') IN ('${AI_SHOW_VISUAL_TOOL}', '${AI_UPDATE_VISUAL_TOOL}') THEN
    json_set(data, '$.input', CASE WHEN json_type(data, '$.input') = 'object' THEN json_remove(json_extract(data, '$.input'), '$.code') ELSE json('{}') END)
  WHEN type = 'tool_use' THEN
    json_patch(json_object('id', json_extract(data, '$.id'), 'name', json_extract(data, '$.name'), 'input', json('{}')), json_object('parent', json_extract(data, '$.parent')))
  WHEN type = 'visual' THEN
    json_set(data, '$.code', '')
  ELSE data END`;

/** 会話を読む用（read_chat）の軽い記録に、過去チャットの図の tool_result を ID 順で混ぜて返す */
export function withOldVisualResults(
  chatId: number,
  events: ChatEvent[],
  readRows: (sql: string, params: SQLInputValue[]) => ChatEvent[],
  columns: string,
  mainOnly: string,
): ChatEvent[] {
  const callIds = events
    .filter((e): e is ChatEventOf<"tool_use"> => e.type === "tool_use" && !e.data.parent && (e.data.name === AI_SHOW_VISUAL_TOOL || e.data.name === AI_UPDATE_VISUAL_TOOL))
    .map((e) => e.data.id);
  if (callIds.length === 0) return events;
  const extra: ChatEvent[] = [];
  for (let i = 0; i < callIds.length; i += 500) {
    const chunk = callIds.slice(i, i + 500);
    extra.push(
      ...readRows(
        `SELECT ${columns} FROM chat_events INDEXED BY idx_chat_events_meta
         WHERE chat_id = ? AND type = 'tool_result' AND ${mainOnly}
           AND json_extract(data, '$.tool_use_id') IN (${chunk.map(() => "?").join(", ")})
         ORDER BY id`,
        [chatId, ...chunk],
      ),
    );
  }
  return extra.length === 0 ? events : [...events, ...extra].sort((a, b) => a.id - b.id);
}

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
