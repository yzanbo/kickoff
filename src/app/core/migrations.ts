import { BASE_SCHEMA_V1 } from "@/foundation/core/db/baseSchema";
import { NOW, type Migration } from "@/foundation/core/db/db";
import { AI_SCHEMA_V1, AI_SCHEMA_V41 } from "@/features/ai/core/schema";
import {
  CHAT_SCHEMA_V1,
  CHAT_SCHEMA_V20,
  CHAT_SCHEMA_V31,
  CHAT_SCHEMA_V37,
  CHAT_SCHEMA_V38,
  CHAT_SCHEMA_V39,
  CHAT_SCHEMA_V40,
  CHAT_SCHEMA_V41,
  CHAT_SCHEMA_V53,
  CHAT_SCHEMA_V54,
  CHAT_SCHEMA_V7,
  CHAT_SCHEMA_V8,
} from "@/features/chat/core/schema";
import { SESSION_LINEAGE_SELECT } from "@/features/chat/core/sessions/sessionLineage";
import { CHAT_EXPIRY_SCHEMA_V39 } from "@/features/chatExpiry/core/schema";
import { DATABASE_SCHEMA_V1 } from "@/features/database/core/schema";
import { DEVICES_SCHEMA_V1, DEVICES_SCHEMA_V13 } from "@/features/devices/core/schema";
import { GITHUB_SCHEMA_V1 } from "@/features/github/core/schema";
import { MEETING_RECORDING_SCHEMA_V17, MEETING_RECORDING_SCHEMA_V18, MEETING_RECORDING_SCHEMA_V43, MEETING_RECORDING_SCHEMA_V55 } from "@/features/meetingRecording/core/schema";
import { GROUPS_SCHEMA_V1 } from "@/features/groups/core/schema";
import { NOTES_SCHEMA_V55 } from "@/features/notes/core/schema";
import { PROJECTS_SCHEMA_V1, PROJECTS_SCHEMA_V19, PROJECTS_SCHEMA_V2, PROJECTS_SCHEMA_V4, PROJECTS_SCHEMA_V50 } from "@/features/projects/core/schema";
import { PROJECT_GROUPS_SCHEMA_V48 } from "@/features/projects/core/groups/schema";
import { PROJECT_TRUST_SCHEMA_V11 } from "@/features/projectTrust/core/schema";
import { PROVIDER_SWITCH_SCHEMA_V1 } from "@/features/providerSwitch/core/schema";
import { REMOTE_IMAGES_SCHEMA_V1, REMOTE_IMAGES_SCHEMA_V3 } from "@/features/remoteImages/core/schema";
import { SNIPPETS_SCHEMA_V1, SNIPPETS_SCHEMA_V49, SNIPPETS_SCHEMA_V5 } from "@/features/snippets/core/schema";
import { TASKS_SCHEMA_V10, TASKS_SCHEMA_V14, TASKS_SCHEMA_V15, TASKS_SCHEMA_V16, TASKS_SCHEMA_V21, TASKS_SCHEMA_V22, TASKS_SCHEMA_V23, TASKS_SCHEMA_V24, TASKS_SCHEMA_V25, TASKS_SCHEMA_V27, TASKS_SCHEMA_V28, TASKS_SCHEMA_V29, TASKS_SCHEMA_V30, TASKS_SCHEMA_V32, TASKS_SCHEMA_V34, TASKS_SCHEMA_V35, TASKS_SCHEMA_V36, TASKS_SCHEMA_V46, TASKS_SCHEMA_V52, TASKS_SCHEMA_V54, TASKS_SCHEMA_V9 } from "@/features/tasks/core/schema";
import { TASKS_SCHEMA_V26 } from "@/features/tasks/core/reviewSidesSchema";
import { STORAGE_SCHEMA_V56 } from "@/features/storage/core/schema";
import { TRASH_SCHEMA_V1, TRASH_SCHEMA_V39 } from "@/features/trash/core/schema";
import { WORKTREES_SCHEMA_V1, WORKTREES_SCHEMA_V12, WORKTREES_SCHEMA_V45, WORKTREES_SCHEMA_V51, WORKTREES_SCHEMA_V6 } from "@/features/worktrees/core/schema";

/**
 * v33: 子チャットは家系のいちばん上の親チャットと同じタスクになる（tasks の chatLinks.ts の resolveChatTaskOrigin）ので、子チャット自身の
 * task_chats の行をなくす。chat の表（chats・chat_events）と tasks の表（task_chats・task_proposals）を一緒に書くので、両方を知る組み立てに置く。
 * どのチャットのタスクも黙って変えないよう、行のある子チャットごとに、書き換える前の形で決める: 同じプロジェクトの先祖を上へたどり（親のある
 * チャットのノートは新しい決まりでは効かないので通り抜ける）、いちばん近い、行を持つ先祖の task_id か、行のないいちばん上の親チャットのノートが
 * タスクのフォルダの中ならそのタスク（resolveChatTaskOrigin と同じく tasks.folder で引く。フォルダの決め方は taskFolderOfNotePath と同じで、置き場
 * 「タスク」の直下のフォルダの中のファイル。タスク候補と「.」で始まるものは除く）が、自分の行の task_id と同じ（どちらも null でない）
 * ときだけ行を消して親に従わせる。ほかは、親から外して（childChats の detachChat と同じ列を変え、同じお知らせと child_moved を残す）
 * 行を残す（親のないチャットは自分の行が効くので、その子チャットと子孫のつながりも変わらない）。アーカイブ・ゴミ箱のチャットも同じ。
 * 最後に、まだ押されていない子チャットへのつなぎ替えの確かめを「済み」にする（子チャットはつなぎ替えない。chats.ts の relinkApplies）
 */
const CHILD_CHAT_TASKS_V33 = `
CREATE TEMP TABLE v33_child_rows (chat_id INTEGER PRIMARY KEY, follow INTEGER NOT NULL CHECK (follow IN (0, 1))) STRICT;
WITH RECURSIVE walk(child_id, project_id, task_id, at_id, steps) AS (
  SELECT c.id, c.project_id, l.task_id, c.parent_chat_id, 0 FROM chats c JOIN task_chats l ON l.chat_id = c.id WHERE c.parent_chat_id IS NOT NULL
  UNION ALL
  SELECT w.child_id, w.project_id, w.task_id, a.parent_chat_id, w.steps + 1 FROM walk w JOIN chats a ON a.id = w.at_id
  WHERE a.project_id = w.project_id AND a.parent_chat_id IS NOT NULL AND w.steps < 64
    AND NOT EXISTS (SELECT 1 FROM task_chats x WHERE x.chat_id = a.id)
)
INSERT INTO v33_child_rows (chat_id, follow)
SELECT w.child_id,
  EXISTS (SELECT 1 FROM chats a JOIN task_chats x ON x.chat_id = a.id WHERE a.id = w.at_id AND a.project_id = w.project_id AND x.task_id = w.task_id)
  OR EXISTS (
    SELECT 1 FROM chats a JOIN tasks t ON t.id = w.task_id AND t.project_id = a.project_id
    WHERE a.id = w.at_id AND a.project_id = w.project_id AND a.parent_chat_id IS NULL AND NOT EXISTS (SELECT 1 FROM task_chats x WHERE x.chat_id = a.id)
      AND a.note_path LIKE 'タスク/%/%' AND t.folder = substr(a.note_path, 5, instr(substr(a.note_path, 5), '/') - 1)
      AND t.folder <> 'タスク候補' AND t.folder NOT LIKE '.%'
  )
FROM walk w WHERE NOT EXISTS (SELECT 1 FROM walk v WHERE v.child_id = w.child_id AND v.steps > w.steps);
INSERT INTO chat_events (chat_id, type, data)
SELECT c.id, 'notice', json_object('message', '子チャットは親チャットと同じタスクになる決まりになったので、このチャットだけにあったタスクのつながりを変えないよう、親チャットから外しました')
FROM chats c JOIN v33_child_rows m ON m.chat_id = c.id WHERE m.follow = 0 ORDER BY c.id;
INSERT INTO chat_events (chat_id, type, data)
SELECT c.parent_chat_id, 'child_moved', json_object('chat_id', c.id, 'title', c.title, 'anchor_event_id', c.parent_event_id, 'to_chat_id', NULL)
FROM chats c JOIN v33_child_rows m ON m.chat_id = c.id WHERE m.follow = 0 ORDER BY c.id;
UPDATE chats SET parent_chat_id = NULL, parent_event_id = NULL, archived_with_parent = 0, group_id = NULL WHERE id IN (SELECT chat_id FROM v33_child_rows WHERE follow = 0);
DELETE FROM task_chats WHERE chat_id IN (SELECT chat_id FROM v33_child_rows WHERE follow = 1);
UPDATE task_proposals SET status = 'stale', resolved_at = ${NOW}
WHERE kind = 'relink_chat' AND status = 'pending' AND json_extract(payload, '$.chat_id') IN (SELECT id FROM chats WHERE parent_chat_id IS NOT NULL);
DROP TABLE v33_child_rows;
`;

/**
 * Kickoff のスキーマの版（user_version は 300 ＋ 版）。v1 は全部の機能の表を FK の向き（参照する表より後ろ）に並べる。
 * 変えるときはこの配列の末尾に版を足す（既存の要素は書き換えない。v1 を書き換えてよいのは、製品版に出す前の作り直しの間だけ）
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    sql: [
      BASE_SCHEMA_V1,
      PROJECTS_SCHEMA_V1,
      AI_SCHEMA_V1,
      GROUPS_SCHEMA_V1,
      CHAT_SCHEMA_V1,
      PROVIDER_SWITCH_SCHEMA_V1,
      REMOTE_IMAGES_SCHEMA_V1,
      SNIPPETS_SCHEMA_V1,
      WORKTREES_SCHEMA_V1,
      GITHUB_SCHEMA_V1,
      DEVICES_SCHEMA_V1,
      TRASH_SCHEMA_V1,
      DATABASE_SCHEMA_V1,
    ].join("\n"),
  },
  { version: 2, sql: PROJECTS_SCHEMA_V2 },
  { version: 3, sql: REMOTE_IMAGES_SCHEMA_V3 },
  { version: 4, sql: PROJECTS_SCHEMA_V4 },
  { version: 5, sql: SNIPPETS_SCHEMA_V5 },
  { version: 6, sql: WORKTREES_SCHEMA_V6 },
  { version: 7, sql: CHAT_SCHEMA_V7 },
  { version: 8, sql: CHAT_SCHEMA_V8 },
  { version: 9, sql: TASKS_SCHEMA_V9 },
  { version: 10, sql: TASKS_SCHEMA_V10 },
  { version: 11, sql: PROJECT_TRUST_SCHEMA_V11 },
  { version: 12, sql: WORKTREES_SCHEMA_V12 },
  { version: 13, sql: DEVICES_SCHEMA_V13 },
  { version: 14, sql: TASKS_SCHEMA_V14 },
  { version: 15, sql: TASKS_SCHEMA_V15 },
  { version: 16, sql: TASKS_SCHEMA_V16 },
  { version: 17, sql: MEETING_RECORDING_SCHEMA_V17 },
  { version: 18, sql: MEETING_RECORDING_SCHEMA_V18 },
  { version: 19, sql: PROJECTS_SCHEMA_V19 },
  { version: 20, sql: CHAT_SCHEMA_V20 },
  { version: 21, sql: TASKS_SCHEMA_V21 },
  { version: 22, sql: TASKS_SCHEMA_V22 },
  { version: 23, sql: TASKS_SCHEMA_V23 },
  { version: 24, sql: TASKS_SCHEMA_V24 },
  { version: 25, sql: TASKS_SCHEMA_V25 },
  { version: 26, sql: TASKS_SCHEMA_V26 },
  { version: 27, sql: TASKS_SCHEMA_V27 },
  { version: 28, sql: TASKS_SCHEMA_V28 },
  { version: 29, sql: TASKS_SCHEMA_V29 },
  { version: 30, sql: TASKS_SCHEMA_V30 },
  { version: 31, sql: CHAT_SCHEMA_V31 },
  { version: 32, sql: TASKS_SCHEMA_V32 },
  { version: 33, sql: CHILD_CHAT_TASKS_V33 },
  { version: 34, sql: TASKS_SCHEMA_V34 },
  { version: 35, sql: TASKS_SCHEMA_V35 },
  { version: 36, sql: TASKS_SCHEMA_V36 },
  // 上限をトークン数でチャットごとに持つので、割合で決めるアプリの設定をなくす（割合からは決められないため、値は移さない）
  { version: 37, sql: `${CHAT_SCHEMA_V37}DELETE FROM settings WHERE key = 'auto_compact_pct';` },
  { version: 38, sql: CHAT_SCHEMA_V38 },
  // 自動アーカイブはなくしたので、その日数の設定も消す
  { version: 39, sql: `${CHAT_SCHEMA_V39}${TRASH_SCHEMA_V39}${CHAT_EXPIRY_SCHEMA_V39}DELETE FROM settings WHERE key = 'auto_archive_days';` },
  // 前からある子チャットの写し元は、chat と providerSwitch の表から割り出して埋める
  { version: 40, sql: `${CHAT_SCHEMA_V40}INSERT OR IGNORE INTO session_sources (session_id, source_id, source_provider, source_cwd)${SESSION_LINEAGE_SELECT};` },
  { version: 41, sql: `${AI_SCHEMA_V41}${CHAT_SCHEMA_V41}` },
  // タスクの状態に「完了確認」を足した。表は変わらないが、この状態を知らない前の Kickoff が DB を開いて一覧を壊さないように、版だけを上げる
  { version: 42, sql: "" },
  { version: 43, sql: MEETING_RECORDING_SCHEMA_V43 },
  // ゴミ箱の種類に「ブランチ」を足した。この種類を知らない前の Kickoff は、戻すを押すと何も戻さずに件だけを消すので、版だけを上げて開かせない
  { version: 44, sql: "" },
  { version: 45, sql: WORKTREES_SCHEMA_V45 },
  { version: 46, sql: TASKS_SCHEMA_V46 },
  // タスクの状態に「設計中」「設計確認」と、頼み方に「設計を頼む」を足した。これらを知らない前の Kickoff に開かせないように、版だけを上げる
  { version: 47, sql: "" },
  { version: 48, sql: PROJECT_GROUPS_SCHEMA_V48 },
  { version: 49, sql: SNIPPETS_SCHEMA_V49 },
  { version: 50, sql: PROJECTS_SCHEMA_V50 },
  { version: 51, sql: WORKTREES_SCHEMA_V51 },
  { version: 52, sql: TASKS_SCHEMA_V52 },
  { version: 53, sql: CHAT_SCHEMA_V53 },
  // 送信待ちの行に、作業場所を移す予約も入る。予約を知らない前の Kickoff は、頼む文を元の場所で送ってしまうので、開かせない
  { version: 54, sql: `${TASKS_SCHEMA_V54}${CHAT_SCHEMA_V54}` },
  // Kickoff が作るフォルダの名前も変わった（「_tasks」など）。前の名前で探す前の Kickoff が開くと、空の「タスク」を作り直すので、この番号で開かせない
  { version: 55, sql: `${MEETING_RECORDING_SCHEMA_V55}${NOTES_SCHEMA_V55}` },
  { version: 56, sql: STORAGE_SCHEMA_V56 },
];
