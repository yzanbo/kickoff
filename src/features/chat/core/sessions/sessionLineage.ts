// 会話の写し元を、記録と親子のつながりから割り出す読み方。写し元の表（session_sources）を作る移行の穴埋めと、その表がまだない
// ほかの Kickoff の DB を読むとき（sessionUse.ts）の両方が同じ文を使う

/**
 * どの会話がどの会話を写したものか（列は session_id・source_id・source_provider・source_cwd）。
 * 子チャットの写した元のチャットは、写した印（conversation_copied）があれば from_chat_id、なければ親。そこからさかのぼった先まで全部のチャットが
 * 使った会話を、子の会話（印があれば印より後のもの）の写し元にする。1 つに絞らないのは、会話の乗り換えで記録の ID が書き換わり、取り違えると
 * 使っている会話を消すため。写し元の AI は、記録のときに担当していた AI（sessionCleanup.ts の collectChatSessions と同じ決め方）。
 * 分岐したチャットは元の記録を写して持つので、ここでは足さない。
 * 流し終えた移行の中身にもなるので、答えの変わる直しはここに書かず、新しい文を足して使い分ける。
 * 移行の 1 文で読むため、providerSwitch の表（chat_provider_sessions）も直に読む
 */
export const SESSION_LINEAGE_SELECT = `
WITH RECURSIVE
marks(chat_id, event_id, from_id) AS MATERIALIZED (
  SELECT chat_id, id, json_extract(data, '$.from_chat_id') FROM chat_events WHERE type = 'conversation_copied'
),
edges(chat_id, source_chat) AS MATERIALIZED (
  SELECT chat_id, from_id FROM marks WHERE from_id IS NOT NULL
  UNION
  SELECT id, parent_chat_id FROM chats WHERE parent_chat_id IS NOT NULL AND id NOT IN (SELECT chat_id FROM marks)
),
lineage(chat_id, source_chat) AS MATERIALIZED (
  SELECT chat_id, source_chat FROM edges
  UNION
  SELECT l.chat_id, e.source_chat FROM lineage l JOIN edges e ON e.chat_id = l.source_chat
),
involved(chat_id) AS MATERIALIZED (SELECT chat_id FROM lineage UNION SELECT source_chat FROM lineage),
switches(chat_id, event_id, from_provider, to_provider) AS MATERIALIZED (
  SELECT chat_id, id, json_extract(data, '$.from'), json_extract(data, '$.to') FROM chat_events
  WHERE type = 'provider_switched' AND chat_id IN (SELECT chat_id FROM involved)
),
uses(chat_id, event_id, session_id, provider) AS MATERIALIZED (
  SELECT e.chat_id, max(e.id), json_extract(e.data, '$.session_id'),
    COALESCE(
      (SELECT s.to_provider FROM switches s WHERE s.chat_id = e.chat_id AND s.event_id < e.id ORDER BY s.event_id DESC LIMIT 1),
      (SELECT s.from_provider FROM switches s WHERE s.chat_id = e.chat_id ORDER BY s.event_id LIMIT 1),
      c.provider)
  FROM chat_events e JOIN chats c ON c.id = e.chat_id
  WHERE e.chat_id IN (SELECT chat_id FROM involved) AND e.type IN ('init', 'result', 'workplace_moved') AND json_extract(e.data, '$.session_id') <> ''
  GROUP BY 1, 3, 4
  UNION ALL
  SELECT id, NULL, session_id, provider FROM chats WHERE session_id IS NOT NULL AND id IN (SELECT chat_id FROM involved)
  UNION ALL
  SELECT chat_id, NULL, session_id, provider FROM chat_provider_sessions WHERE chat_id IN (SELECT chat_id FROM involved)
)
SELECT DISTINCT mine.session_id AS session_id, theirs.session_id AS source_id, theirs.provider AS source_provider, COALESCE(c.worktree_path, p.repo_path) AS source_cwd
FROM lineage l
JOIN uses mine ON mine.chat_id = l.chat_id AND (mine.event_id IS NULL OR mine.event_id > COALESCE((SELECT min(m.event_id) FROM marks m WHERE m.chat_id = l.chat_id), 0))
JOIN uses theirs ON theirs.chat_id = l.source_chat AND theirs.session_id <> mine.session_id
JOIN chats c ON c.id = l.source_chat
JOIN projects p ON p.id = c.project_id`;
