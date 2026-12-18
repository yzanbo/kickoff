import { BASE_SCHEMA_V1 } from "@/foundation/core/db/baseSchema";
import type { Migration } from "@/foundation/core/db/db";
import { AI_SCHEMA_V1 } from "@/features/ai/core/schema";
import { CHAT_SCHEMA_V1, CHAT_SCHEMA_V20, CHAT_SCHEMA_V31, CHAT_SCHEMA_V7, CHAT_SCHEMA_V8 } from "@/features/chat/core/schema";
import { DATABASE_SCHEMA_V1 } from "@/features/database/core/schema";
import { DEVICES_SCHEMA_V1, DEVICES_SCHEMA_V13 } from "@/features/devices/core/schema";
import { GITHUB_SCHEMA_V1 } from "@/features/github/core/schema";
import { MEETING_RECORDING_SCHEMA_V17, MEETING_RECORDING_SCHEMA_V18 } from "@/features/meetingRecording/core/schema";
import { GROUPS_SCHEMA_V1 } from "@/features/groups/core/schema";
import { PROJECTS_SCHEMA_V1, PROJECTS_SCHEMA_V19, PROJECTS_SCHEMA_V2, PROJECTS_SCHEMA_V4 } from "@/features/projects/core/schema";
import { PROJECT_TRUST_SCHEMA_V11 } from "@/features/projectTrust/core/schema";
import { PROVIDER_SWITCH_SCHEMA_V1 } from "@/features/providerSwitch/core/schema";
import { REMOTE_IMAGES_SCHEMA_V1, REMOTE_IMAGES_SCHEMA_V3 } from "@/features/remoteImages/core/schema";
import { SNIPPETS_SCHEMA_V1, SNIPPETS_SCHEMA_V5 } from "@/features/snippets/core/schema";
import { TASKS_SCHEMA_V10, TASKS_SCHEMA_V14, TASKS_SCHEMA_V15, TASKS_SCHEMA_V16, TASKS_SCHEMA_V21, TASKS_SCHEMA_V22, TASKS_SCHEMA_V23, TASKS_SCHEMA_V24, TASKS_SCHEMA_V25, TASKS_SCHEMA_V26, TASKS_SCHEMA_V27, TASKS_SCHEMA_V28, TASKS_SCHEMA_V29, TASKS_SCHEMA_V30, TASKS_SCHEMA_V32, TASKS_SCHEMA_V9 } from "@/features/tasks/core/schema";
import { TRASH_SCHEMA_V1 } from "@/features/trash/core/schema";
import { WORKTREES_SCHEMA_V1, WORKTREES_SCHEMA_V12, WORKTREES_SCHEMA_V6 } from "@/features/worktrees/core/schema";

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
];
