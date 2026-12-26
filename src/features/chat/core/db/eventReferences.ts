// 記録（chat_events）が指しているセッションと添付を、チャットをまたいで探す読み取り。
// 部分索引 idx_chat_events_session・idx_chat_events_upload（schema.ts）で、関係する記録だけを読む。種類の一覧は索引の WHERE と並び順まで同じ、
// 式は索引と同じ書き方にする（違うと、エラーも出ずに全部の記録を読む。eventIndex.test.ts が見張る）。一覧を変えるときは、新しい版の移行で索引も作り直す
import type { DatabaseSync } from "node:sqlite";
import type { ChatEventData, ChatEventType } from "@shared/chat/chatEvent";

const typeIn = (types: readonly ChatEventType[]) => `type IN (${types.map((t) => `'${t}'`).join(", ")})`;

/** 中身に session_id を持つ記録の種類 */
type SessionIdEvent = ChatEventData extends infer E ? (E extends { type: infer T extends ChatEventType } ? ("session_id" extends keyof E ? T : never) : never) : never;
/**
 * session_id を持つ記録のうち、会話を使っているものに数えるか（種類を増やすと、ここに書くまで型の検査で落ちる。数え漏らすと、使っている会話を消す）。
 * 数える種類の並びは、部分索引の WHERE と同じにする
 */
const SESSION_ID_EVENTS: Record<SessionIdEvent, boolean> = {
  init: true,
  result: true,
  workplace_moved: true,
  // ToDo がどの会話のものかの印だけで、会話の続きには使わない
  todo_snapshot: false,
  todo_resolution: false,
  // 続きから再開できるかの印だけで、チャットのいまの会話でなければ使わない
  workflow: false,
};
/** 会話の続きに使うセッションを指す記録 */
const SESSION_EVENTS = typeIn((Object.keys(SESSION_ID_EVENTS) as SessionIdEvent[]).filter((type) => SESSION_ID_EVENTS[type]));
/** 添付の ID を中身に持つ記録（自分の発言・質問への回答・AI の交代・作業場所を移して新しい会話にした引き継ぎ・記録での引き継ぎ） */
const UPLOAD_EVENTS = typeIn(["user", "approval_resolved", "provider_switched", "workplace_moved", "transcript_handoff"]);

const SESSION_ID = "json_extract(data, '$.session_id')";

/** 添付の ID（uuid）の形 */
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

const sidsOf = (rows: unknown[]) => new Set((rows as { sid: string }[]).map((r) => r.sid));

/** ids のうち、チャット（ゴミ箱のものも）の session_id か記録が指しているもの（ほかの Kickoff の DB にも使うので INDEXED BY は付けない。索引のない前の版の DB で例外になる） */
export function sessionIdsAmong(db: DatabaseSync, ids: readonly string[]): Set<string> {
  if (ids.length === 0) return new Set();
  const marks = ids.map(() => "?").join(", ");
  return sidsOf(
    db
      .prepare(
        `SELECT session_id AS sid FROM chats WHERE session_id IN (${marks})
         UNION SELECT ${SESSION_ID} FROM chat_events WHERE ${SESSION_EVENTS} AND ${SESSION_ID} IN (${marks})`,
      )
      .all(...ids, ...ids),
  );
}

/** チャットの記録の中の uuid（添付の保存先のフォルダ名と同じ形。添付でない uuid も混ざるので、使う側が保存先にあるかで見分ける） */
export function uploadIdsInChats(db: DatabaseSync, chatIds: readonly number[]): Set<string> {
  const ids = new Set<string>();
  if (chatIds.length === 0) return ids;
  const rows = db.prepare(`SELECT data FROM chat_events WHERE chat_id IN (${chatIds.map(() => "?").join(",")}) AND ${UPLOAD_EVENTS}`).all(...chatIds) as { data: string }[];
  for (const { data } of rows) for (const m of data.matchAll(UUID_PATTERN)) ids.add(m[0]);
  return ids;
}

/** uploadIds のうち、記録か送信待ち・預かり・画面へ戻す文が使っているもの。記録と出す箱を 1 回だけ読んで uuid を集める（添付ごとに全部の記録を探さない） */
export function uploadIdsAmong(db: DatabaseSync, uploadIds: readonly string[]): Set<string> {
  const used = new Set<string>();
  if (uploadIds.length === 0) return used;
  const wanted = new Set(uploadIds);
  const rows = db.prepare(`SELECT data AS text FROM chat_events WHERE ${UPLOAD_EVENTS} UNION ALL SELECT now || later FROM chat_outbox UNION ALL SELECT body FROM chat_returned_drafts`).all() as { text: string }[];
  for (const { text } of rows) for (const m of text.matchAll(UUID_PATTERN)) if (wanted.has(m[0])) used.add(m[0]);
  return used;
}
