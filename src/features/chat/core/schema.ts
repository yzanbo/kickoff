import type { Chat } from "@shared/chat/types";
import { NOW } from "@/foundation/core/db/db";
import { col, table } from "@/foundation/core/db/table";
import type { SkippedFile } from "@shared/chat/fileRestore";

/**
 * チャット（v1）。
 * - chats: 子チャットは parent_chat_id（親を消すと子孫も消える）と parent_event_id（親の会話のどの記録から聞いたか）。note_path はノートのチャットのノート
 *   （ノートのフォルダからの相対）。github_* は結び付いた issue・PR（3 つがそろって NULL か、そろって値がある。表の CHECK）。untracked_only は Git で管理していない
 *   ファイルだけを書けるチャット。resume_pending は前回の終了で作業の途中で止まった印、ai_generation は AI が作った世代（どちらも店の中だけ）。
 *   archived_with_parent は親と一緒にアーカイブした印、trashed_with は一緒にゴミ箱に入れた行（trash_items.id）。position は手動の並び（null = まだ並べていない）
 * - chat_events: 自分の発言とメインの AI の返答（type が user / サブエージェントでない text）の文は生成列 text に出し、全文検索の索引 chat_event_search
 *   （trigram で部分一致）はビュー chat_event_texts を中身にしてトリガーで追従させる。idx_chat_events_meta は記録の軽い形と大きさを data を解かずに読む覆う索引
 *   （式は店の SQL と同じに書く。チャットごとの読み取りはこれか主キーで引くので (chat_id, id) だけの索引は作らない。eventIndex.test.ts）。
 *   チャットをまたいでセッションと添付を探す読み取り（db/eventReferences.ts）は、部分索引 idx_chat_events_session・idx_chat_events_upload（v38）で引く
 * - session_id: いまの AI（provider）のセッションの正（離れた AI のセッションの覚えは providerSwitch の表）
 * - agent_sessions: Kickoff が作ったセッションの覚え（チャットを消しても残す。使われなくなったら会話記録をゴミ箱へ）
 */
export const CHAT_SCHEMA_V1 = `
CREATE TABLE chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  group_id INTEGER REFERENCES chat_groups(id) ON DELETE SET NULL,
  parent_chat_id INTEGER REFERENCES chats(id) ON DELETE CASCADE,
  parent_event_id INTEGER CHECK (parent_event_id > 0),
  note_path TEXT CHECK (note_path <> ''),
  github_repo TEXT CHECK (github_repo <> ''),
  github_number INTEGER CHECK (github_number > 0),
  github_kind TEXT CHECK (github_kind <> ''),
  title TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  model TEXT,
  effort TEXT,
  permission_mode TEXT NOT NULL,
  fast_mode INTEGER NOT NULL DEFAULT 0 CHECK (fast_mode IN (0, 1)),
  sandbox_enabled INTEGER NOT NULL DEFAULT 1 CHECK (sandbox_enabled IN (0, 1)),
  edit_scope_enabled INTEGER NOT NULL DEFAULT 1 CHECK (edit_scope_enabled IN (0, 1)),
  untracked_only INTEGER NOT NULL DEFAULT 0 CHECK (untracked_only IN (0, 1)),
  worktree_path TEXT CHECK (worktree_path <> ''),
  branch TEXT CHECK (branch <> ''),
  finished_worktree_branch TEXT CHECK (finished_worktree_branch <> ''),
  status TEXT NOT NULL,
  session_id TEXT,
  error TEXT,
  turn_started_at TEXT,
  unread INTEGER NOT NULL DEFAULT 0 CHECK (unread IN (0, 1)),
  resume_pending INTEGER NOT NULL DEFAULT 0 CHECK (resume_pending IN (0, 1)),
  ai_generation INTEGER NOT NULL DEFAULT 0 CHECK (ai_generation >= 0),
  cost_usd REAL NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  num_turns INTEGER NOT NULL DEFAULT 0 CHECK (num_turns >= 0),
  context_tokens INTEGER,
  context_window INTEGER,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  position INTEGER,
  archived_at TEXT,
  archived_with_parent INTEGER NOT NULL DEFAULT 0 CHECK (archived_with_parent IN (0, 1)),
  trashed_at TEXT,
  trashed_with TEXT CHECK (trashed_with <> ''),
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  active_at TEXT NOT NULL DEFAULT (${NOW}),
  CHECK ((github_repo IS NULL) = (github_number IS NULL) AND (github_repo IS NULL) = (github_kind IS NULL))
) STRICT;
CREATE INDEX idx_chats_project ON chats(project_id, archived_at, active_at);
CREATE INDEX idx_chats_worktree ON chats(project_id, worktree_path) WHERE worktree_path IS NOT NULL;
CREATE INDEX idx_chats_group ON chats(group_id) WHERE group_id IS NOT NULL;
CREATE INDEX idx_chats_running ON chats(status) WHERE status = 'running';
CREATE INDEX idx_chats_parent ON chats(parent_chat_id) WHERE parent_chat_id IS NOT NULL;
CREATE INDEX idx_chats_note ON chats(project_id, note_path) WHERE note_path IS NOT NULL;
CREATE INDEX idx_chats_trashed_with ON chats(trashed_with) WHERE trashed_with IS NOT NULL;
CREATE INDEX idx_chats_resume_pending ON chats(resume_pending) WHERE resume_pending = 1;
CREATE TRIGGER chats_group_project_insert BEFORE INSERT ON chats
WHEN new.group_id IS NOT NULL AND (SELECT project_id FROM chat_groups WHERE id = new.group_id) IS NOT new.project_id
BEGIN
  SELECT RAISE(ABORT, 'chat group belongs to another project');
END;
CREATE TRIGGER chats_group_project_update BEFORE UPDATE OF group_id, project_id ON chats
WHEN new.group_id IS NOT NULL AND (SELECT project_id FROM chat_groups WHERE id = new.group_id) IS NOT new.project_id
BEGIN
  SELECT RAISE(ABORT, 'chat group belongs to another project');
END;
CREATE TABLE chat_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data) AND json_type(data) = 'object'),
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  text TEXT GENERATED ALWAYS AS (
    CASE WHEN type = 'user' OR (type = 'text' AND json_extract(data, '$.parent') IS NULL) THEN json_extract(data, '$.text') END
  ) VIRTUAL
) STRICT;
CREATE INDEX idx_chat_events_meta ON chat_events(
  chat_id, id, type,
  json_extract(data, '$.id'), json_extract(data, '$.name'), json_extract(data, '$.parent'), json_extract(data, '$.tool_use_id'),
  json_extract(data, '$.task_id'), json_extract(data, '$.status'), length(data)
);
CREATE VIEW chat_event_texts AS SELECT id, text FROM chat_events WHERE text IS NOT NULL;
CREATE VIRTUAL TABLE chat_event_search USING fts5(text, content = 'chat_event_texts', content_rowid = 'id', tokenize = 'trigram');
CREATE TRIGGER chat_events_search_insert AFTER INSERT ON chat_events WHEN new.text IS NOT NULL BEGIN
  INSERT INTO chat_event_search (rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER chat_events_search_delete AFTER DELETE ON chat_events WHEN old.text IS NOT NULL BEGIN
  INSERT INTO chat_event_search (chat_event_search, rowid, text) VALUES ('delete', old.id, old.text);
END;
CREATE TRIGGER chat_events_search_update AFTER UPDATE OF type, data ON chat_events BEGIN
  INSERT INTO chat_event_search (chat_event_search, rowid, text) SELECT 'delete', old.id, old.text WHERE old.text IS NOT NULL;
  INSERT INTO chat_event_search (rowid, text) SELECT new.id, new.text WHERE new.text IS NOT NULL;
END;
CREATE TABLE chat_outbox (
  chat_id INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  now TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(now) AND json_type(now) = 'array'),
  later TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(later) AND json_type(later) = 'array'),
  stops TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(stops) AND json_type(stops) = 'array'),
  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1))
) STRICT;
CREATE TABLE agent_sessions (
  session_id TEXT PRIMARY KEY CHECK (session_id <> ''),
  provider TEXT NOT NULL CHECK (provider <> ''),
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  cwd TEXT NOT NULL CHECK (cwd <> ''),
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
`;

/**
 * ファイルの控え（v7）。作業の始め（kind = start。prompt_id はその作業を始めた自分の発言の message_uuid）と終わり（end）に取った作業場所の控え。
 * position は頼んだときのチャットの最後の記録の ID（作業の途中に伝えた発言の控えを探す目印）、tree は控えの置き場の Git の木（取れなかった・取っている途中は NULL）、
 * skipped は控えなかったファイル（大きい・読めない）の JSON の配列。行の ID の順が頼んだ順（同じチャットの控えは 1 つずつ頼む）
 */
export const CHAT_SCHEMA_V7 = `
CREATE TABLE file_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind <> ''),
  prompt_id TEXT CHECK (prompt_id <> ''),
  position INTEGER NOT NULL CHECK (position >= 0),
  workdir TEXT NOT NULL CHECK (workdir <> ''),
  tree TEXT CHECK (tree <> ''),
  skipped TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(skipped) AND json_type(skipped) = 'array'),
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_file_snapshots_chat ON file_snapshots(chat_id, id);
`;

/**
 * 失敗の扱い（v8）。chats.failure_handling（値は FAILURE_HANDLINGS。一覧は CHECK にしない）。NULL は本当の失敗か、失敗でない。
 * 前からあるチャットのうち、もう読んだ失敗（未読でない）は確認したにする（入れ替えたとたんに古い失敗がまとめて出てこないように）。
 * idx_chats_awaiting_resume は起動時の復旧（recoverInterrupted）が、自動の再開を待っていた失敗を引くため
 */
export const CHAT_SCHEMA_V8 = `
ALTER TABLE chats ADD COLUMN failure_handling TEXT CHECK (failure_handling <> '');
UPDATE chats SET failure_handling = 'acknowledged' WHERE status = 'failed' AND unread = 0;
CREATE INDEX idx_chats_awaiting_resume ON chats(failure_handling) WHERE failure_handling = 'awaiting_resume';
`;

/**
 * やり取りの全文検索に、これから描く新しい図（visual の show の lead・title と、update で題名が変わったときの title）を加える（v20）。
 * サブエージェントの図（parent あり）・失敗（error）・過去の tool_use の図・題名の変わらない update は対象外
 */
export const CHAT_SCHEMA_V20 = `
DROP TRIGGER IF EXISTS chat_events_search_insert;
DROP TRIGGER IF EXISTS chat_events_search_delete;
DROP TRIGGER IF EXISTS chat_events_search_update;
DROP VIEW IF EXISTS chat_event_texts;
ALTER TABLE chat_events DROP COLUMN text;
ALTER TABLE chat_events ADD COLUMN text TEXT GENERATED ALWAYS AS (
  CASE
    WHEN type = 'user' OR (type = 'text' AND json_extract(data, '$.parent') IS NULL) THEN json_extract(data, '$.text')
    WHEN type = 'visual' AND json_extract(data, '$.parent') IS NULL AND json_extract(data, '$.action') = 'show' THEN
      CASE
        WHEN nullif(trim(coalesce(json_extract(data, '$.title'), '')), '') IS NOT NULL
          THEN coalesce(json_extract(data, '$.lead'), '') || char(10) || trim(json_extract(data, '$.title'))
        ELSE nullif(json_extract(data, '$.lead'), '')
      END
    WHEN type = 'visual' AND json_extract(data, '$.parent') IS NULL AND json_extract(data, '$.action') = 'update' AND json_extract(data, '$.title_changed') = 1 THEN
      nullif(trim(coalesce(json_extract(data, '$.title'), '')), '')
  END
) VIRTUAL;
CREATE VIEW chat_event_texts AS SELECT id, text FROM chat_events WHERE text IS NOT NULL;
CREATE TRIGGER chat_events_search_insert AFTER INSERT ON chat_events WHEN new.text IS NOT NULL BEGIN
  INSERT INTO chat_event_search (rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER chat_events_search_delete AFTER DELETE ON chat_events WHEN old.text IS NOT NULL BEGIN
  INSERT INTO chat_event_search (chat_event_search, rowid, text) VALUES ('delete', old.id, old.text);
END;
CREATE TRIGGER chat_events_search_update AFTER UPDATE OF type, data ON chat_events BEGIN
  INSERT INTO chat_event_search (chat_event_search, rowid, text) SELECT 'delete', old.id, old.text WHERE old.text IS NOT NULL;
  INSERT INTO chat_event_search (rowid, text) SELECT new.id, new.text WHERE new.text IS NOT NULL;
END;
INSERT INTO chat_event_search(chat_event_search) VALUES('rebuild');
`;

/**
 * v31: 一続きの作業（あるターンと、それを自動の再開・確かめで続けたターン）の ID と始まった時刻（いま・最後に動かした作業のもの）と、
 * AI が create_chat で作った子チャットの、作ったほうの一続きの作業。止まった作業を上の機能が取り消すかを決めるのに使う（どれも店の中だけ。ID と時刻はそろって NULL か値がある）
 */
export const CHAT_SCHEMA_V31 = `
ALTER TABLE chats ADD COLUMN work_chain_id TEXT CHECK (work_chain_id <> '');
ALTER TABLE chats ADD COLUMN work_chain_at TEXT CHECK ((work_chain_at IS NULL) = (work_chain_id IS NULL));
ALTER TABLE chats ADD COLUMN creator_chain_id TEXT CHECK (creator_chain_id <> '');
ALTER TABLE chats ADD COLUMN creator_chain_at TEXT CHECK ((creator_chain_at IS NULL) = (creator_chain_id IS NULL));
`;

/**
 * v37: チャットごとの自動圧縮の上限（トークン数。NULL = その AI・モデルの既定）と、AI が知らせた枠・始まる位置・有効か（実測。NULL = まだ）。
 * 上限の下限は CLI の都合で変わるので、ここでは正の数だけを確かめ、入口の検証（@shared/ai/autoCompact の定数）で守る
 */
export const CHAT_SCHEMA_V37 = `
ALTER TABLE chats ADD COLUMN auto_compact_tokens INTEGER CHECK (auto_compact_tokens > 0);
ALTER TABLE chats ADD COLUMN context_auto_compact_window INTEGER CHECK (context_auto_compact_window > 0);
ALTER TABLE chats ADD COLUMN context_auto_compact_threshold INTEGER CHECK (context_auto_compact_threshold > 0);
ALTER TABLE chats ADD COLUMN context_auto_compact_enabled INTEGER CHECK (context_auto_compact_enabled IN (0, 1));
`;

/**
 * v38: 記録が指すセッションと添付を、チャットをまたいで探すための部分索引（なければ、片付けのたびに全部の記録を読んでコアが止まる）。
 * WHERE の種類は db/eventReferences.ts の一覧と並び順まで同じにする（違うと、エラーも出ずに使われない）。一覧を変えるときは、新しい版で索引を作り直す
 * （ここに一覧の定数を読み込むと、流し終えた版の中身まで変わるので、文字のまま書く）
 */
export const CHAT_SCHEMA_V38 = `
CREATE INDEX idx_chat_events_session ON chat_events(json_extract(data, '$.session_id')) WHERE type IN ('init', 'result', 'workplace_moved');
CREATE INDEX idx_chat_events_upload ON chat_events(type) WHERE type IN ('user', 'approval_resolved', 'provider_switched', 'workplace_moved', 'transcript_handoff');
`;

/**
 * v39: 30 日で消すための列。kept_from は「あと 30 日残す」・ゴミ箱やアーカイブから戻した・固定を外した時刻（NULL = どれもしていない。最後に動いた日と
 * 並べて、新しい方から数える）。アーカイブすると固定も外れる決まりになったので、前からあるアーカイブ済みの固定も外す（残すと、いつまでも消えない）
 */
export const CHAT_SCHEMA_V39 = `
ALTER TABLE chats ADD COLUMN kept_from TEXT CHECK (kept_from <> '');
UPDATE chats SET pinned = 0 WHERE archived_at IS NOT NULL AND pinned = 1;
`;

/**
 * v40: AI の会話の後始末。
 * - session_sources: 会話（session_id）と、その写し元（source_id。さかのぼった先まで全部）。写した会話が残る間は写し元を消さない（Gemini の大きな
 *   ファイルは写し元のフォルダを指し、Codex は写し元を消すのを断る）。source_provider・source_cwd は、写し元を agent_sessions に戻すときに使う。
 *   前からある子チャットの分は、移行が sessions/sessionLineage.ts の読み方で埋める
 * - restored_sessions: ゴミ箱から「元に戻す」で戻した会話（どのチャットも使っていなくても片付けない）。checked_at は、AI の側にまだあるかを最後に確かめた時刻（NULL = まだ）
 */
export const CHAT_SCHEMA_V40 = `
CREATE TABLE session_sources (
  session_id TEXT NOT NULL CHECK (session_id <> ''),
  source_id TEXT NOT NULL CHECK (source_id <> '' AND source_id <> session_id),
  source_provider TEXT NOT NULL CHECK (source_provider <> ''),
  source_cwd TEXT NOT NULL CHECK (source_cwd <> ''),
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  PRIMARY KEY (session_id, source_id)
) STRICT;
CREATE INDEX idx_session_sources_source ON session_sources(source_id);
CREATE TABLE restored_sessions (
  session_id TEXT PRIMARY KEY CHECK (session_id <> ''),
  provider TEXT NOT NULL CHECK (provider <> ''),
  restored_at TEXT NOT NULL,
  checked_at TEXT
) STRICT;
`;

/**
 * v41: AI の会話の片付けが、続けてできていない理由。scope は調べる相手（いまは 'sibling' = もう片方の Kickoff の DB だけ）、since は続けて失敗し始めた時刻。
 * 1 回でもできたら行を消す。Kickoff を毎日終える人でも「1 日続けて」を数えられるように、DB に置く
 */
export const CHAT_SCHEMA_V41 = `
CREATE TABLE session_cleanup_health (
  scope TEXT PRIMARY KEY CHECK (scope <> ''),
  reason TEXT NOT NULL CHECK (reason <> ''),
  since TEXT NOT NULL
) STRICT;
`;

/**
 * v53: ultracode をオンにしたかと、ワークフローの規模の目安（NULL = 指定しない）。規模の一覧は Claude Code の都合で増えるので CHECK にせず、
 * 読むときに一覧にない値を NULL とみなす
 */
export const CHAT_SCHEMA_V53 = `
ALTER TABLE chats ADD COLUMN ultracode INTEGER NOT NULL DEFAULT 0 CHECK (ultracode IN (0, 1));
ALTER TABLE chats ADD COLUMN workflow_size TEXT;
`;

/**
 * v54: 取りやめた予約の文・添付・選びを、画面へ戻すまで置く表（chat_id が NULL = 新しいチャットの画面へ、ほかはそのチャットの入力欄へ）。
 * 受け取ると消すので、番号を使い回さない（使い回すと、前の番号を覚えた画面が別の文を受け取る）
 */
export const CHAT_SCHEMA_V54 = `
CREATE TABLE chat_returned_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  chat_id INTEGER REFERENCES chats(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (json_valid(body) AND json_type(body) = 'object'),
  created_at TEXT NOT NULL
) STRICT;
`;

/** file_snapshots の表の列（行の型は FileSnapshotRow） */
export const fileSnapshotsTable = table(
  "file_snapshots",
  {
    id: col.int(),
    chat_id: col.int(),
    kind: col.text<"start" | "end">(),
    prompt_id: col.text().nullable(),
    position: col.int(),
    workdir: col.text(),
    tree: col.text().nullable(),
    skipped: col.json<SkippedFile[]>(),
    created_at: col.time(),
  },
  { order: "id" },
);

/**
 * chats の表の列（行の型は Chat。並びは DDL と同じ = 応答の項目の順）。ゴミ箱に入れた行（trashed_at）はふだん隠す。店の中だけの列は hidden。
 * 最後に動いた時刻 active_at を進めるのは、状態（status）を変える更新だけ（db/chats.ts の update）
 */
export const chatsTable = table(
  "chats",
  {
    id: col.int(),
    project_id: col.int(),
    group_id: col.int().nullable(),
    parent_chat_id: col.int().nullable(),
    parent_event_id: col.int().nullable(),
    note_path: col.text().nullable(),
    github_repo: col.text().nullable(),
    github_number: col.int().nullable(),
    github_kind: col.text<NonNullable<Chat["github_kind"]>>().nullable(),
    title: col.text(),
    provider: col.text<Chat["provider"]>(),
    model: col.text().nullable(),
    effort: col.text<NonNullable<Chat["effort"]>>().nullable(),
    permission_mode: col.text<Chat["permission_mode"]>(),
    fast_mode: col.bool(),
    sandbox_enabled: col.bool(),
    edit_scope_enabled: col.bool(),
    untracked_only: col.bool(),
    worktree_path: col.text().nullable(),
    branch: col.text().nullable(),
    finished_worktree_branch: col.text().nullable(),
    status: col.text<Chat["status"]>(),
    session_id: col.text().nullable(),
    error: col.text().nullable(),
    turn_started_at: col.time().nullable(),
    unread: col.bool(),
    resume_pending: col.bool().hidden(),
    ai_generation: col.int().hidden(),
    cost_usd: col.real(),
    num_turns: col.int(),
    context_tokens: col.int().nullable(),
    context_window: col.int().nullable(),
    pinned: col.bool(),
    position: col.int().nullable(),
    archived_at: col.time().nullable(),
    archived_with_parent: col.bool().hidden(),
    trashed_at: col.time().nullable().hidden(),
    trashed_with: col.text().nullable().hidden(),
    created_at: col.time(),
    active_at: col.time(),
    failure_handling: col.text<NonNullable<Chat["failure_handling"]>>().nullable(),
    work_chain_id: col.text().nullable().hidden(),
    work_chain_at: col.time().nullable().hidden(),
    creator_chain_id: col.text().nullable().hidden(),
    creator_chain_at: col.time().nullable().hidden(),
    auto_compact_tokens: col.int().nullable(),
    context_auto_compact_window: col.int().nullable(),
    context_auto_compact_threshold: col.int().nullable(),
    context_auto_compact_enabled: col.bool().nullable(),
    kept_from: col.time().nullable().hidden(),
    ultracode: col.bool(),
    workflow_size: col.text<NonNullable<Chat["workflow_size"]>>().nullable(),
  },
  { hide: { column: "trashed_at" } },
);
