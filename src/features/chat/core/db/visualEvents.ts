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

/** ?after= のつなぎ直し用に、指定範囲内で後から parent が確定した図イベントだけを読む */
export function parentedVisualsInRange(
  chatId: number,
  afterId: number,
  upToId: number,
  readRows: (sql: string, params: SQLInputValue[]) => ChatEvent[],
  columns: string,
): ChatEvent[] {
  return readRows(
    `SELECT ${columns} FROM chat_events INDEXED BY idx_chat_events_meta
     WHERE chat_id = ? AND id > ? AND id <= ? AND type = 'visual' AND json_extract(data, '$.parent') IS NOT NULL
     ORDER BY id`,
    [chatId, afterId, upToId],
  );
}

/** parent 事後確定のターン内照合だけで使う軽量イベント（code・無関係な input・result 本文を省く） */
const BINDING_LIGHT_DATA = `CASE
  WHEN type = 'visual' AND json_extract(data, '$.code') IS NOT NULL THEN json_set(data, '$.code', '')
  WHEN type = 'tool_use' THEN
    json_patch(
      json_object(
        'id', json_extract(data, '$.id'),
        'name', json_extract(data, '$.name'),
        'input', json_patch(
          '{}',
          json_object(
            'kind', json_extract(data, '$.input.kind'),
            'title', json_extract(data, '$.input.title'),
            'visual_id', json_extract(data, '$.input.visual_id')
          )
        )
      ),
      json_object('parent', json_extract(data, '$.parent'))
    )
  WHEN type = 'result' THEN json_patch('{}', json_object('status', json_extract(data, '$.status')))
  ELSE data END`;

/** parent 事後確定のターン内照合に必要な軽量イベントだけを読む */
export function turnVisualBindingEvents(
  chatId: number,
  afterId: number,
  readRows: (sql: string, params: SQLInputValue[]) => ChatEvent[],
): ChatEvent[] {
  return readRows(
    `SELECT id, chat_id, type, ${BINDING_LIGHT_DATA} AS data, created_at
     FROM chat_events INDEXED BY idx_chat_events_meta
     WHERE chat_id = ? AND id > ? AND type IN ('tool_use', 'tool_result', 'visual', 'result')
     ORDER BY id`,
    [chatId, afterId],
  );
}

/** SQLite の IN 句の上限を避けるために配列を一定件数ずつに分ける */
function chunked<T>(items: readonly T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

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
  for (const chunk of chunked(callIds)) {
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

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string") return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 過去チャットの旧記録（tool_result + tool_use）から図の存在と確定題名を引き、後続の新記録 update を重ねる */
function findLegacyVisualTitle(
  db: DatabaseSync,
  chatId: number,
  visualId: string,
  newUpdates: readonly { id: number; title: string | null }[],
  mainOnly = false,
): { exists: boolean; title: string | null } {
  const mainFilter = mainOnly ? " AND json_extract(data, '$.parent') IS NULL" : "";
  const resultRows = db
    .prepare(
      `SELECT json_extract(data, '$.tool_use_id') AS tool_use_id
       FROM chat_events INDEXED BY idx_chat_events_meta
       WHERE chat_id = ? AND type = 'tool_result'${mainFilter} AND json_extract(data, '$.is_error') = 0
         AND instr(json_extract(data, '$.content'), ?) > 0
       ORDER BY id`,
    )
    .all(chatId, visualIdLine(visualId)) as { tool_use_id: unknown }[];

  const callIds = [...new Set(resultRows.map((r) => r.tool_use_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
  if (callIds.length === 0) return { exists: false, title: null };

  const useRows: { id: number; name: unknown; input: unknown }[] = [];
  for (const chunk of chunked(callIds)) {
    useRows.push(
      ...(db
        .prepare(
          `SELECT id, json_extract(data, '$.name') AS name, json_extract(data, '$.input') AS input
           FROM chat_events INDEXED BY idx_chat_events_meta
           WHERE chat_id = ? AND type = 'tool_use'${mainFilter} AND json_extract(data, '$.id') IN (${chunk.map(() => "?").join(", ")})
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
    const title = nonEmptyTitle(parseJsonObject(row.input).title);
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

/**
 * 指定した図の ID がこのチャットに存在するか、および現時点での確定題名を引く。
 * コア記録の visual（show / update）を優先し、show がなければ過去チャットの tool_result + tool_use から互換解決する
 */
export function findVisualTitle(
  db: DatabaseSync,
  chatId: number,
  visualId: string,
  opts?: { mainOnly?: boolean },
): { exists: boolean; title: string | null } {
  const mainOnly = opts?.mainOnly ?? false;
  const mainFilter = mainOnly ? " AND json_extract(data, '$.parent') IS NULL" : "";
  const newRows = db
    .prepare(
      `SELECT id, json_extract(data, '$.action') AS action, json_extract(data, '$.visual_id') AS visual_id, json_extract(data, '$.title') AS title
       FROM chat_events INDEXED BY idx_chat_events_meta
       WHERE chat_id = ? AND type = 'visual'${mainFilter}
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
  return findLegacyVisualTitle(db, chatId, visualId, newUpdates, mainOnly);
}
