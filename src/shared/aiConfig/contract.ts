// AI の設定の HTTP API の取り決め（この Mac の画面だけ。端末からは受けない）
import { route, type Contract, type WorkdirQuery } from "@shared/foundation/contract";
import type {
  AiConfigCreateResult,
  AiConfigDeleteResult,
  AiConfigFileContent,
  AiConfigList,
  AiConfigRestoreResult,
  AiConfigSaveResult,
  AiConfigSnapshotContent,
  AiConfigSnapshotMeta,
} from "./types";

type FileQuery = WorkdirQuery & { path: string };
type SnapshotQuery = WorkdirQuery & { path: string; id: string };

export const aiConfigContract = {
  /** AI の設定ファイルの一覧（共通プロジェクトはすべてのプロジェクト・管理者の分だけ） */
  "GET /api/projects/:projectId/ai-config/list": route<never, AiConfigList, WorkdirQuery>({ workdir: true }),
  /** AI の設定ファイルの中身を読む（一覧にないパス・人が直さないもの・断るリンク先は 400） */
  "GET /api/projects/:projectId/ai-config/file": route<never, AiConfigFileContent, FileQuery>({ workdir: true }),
  /** AI の設定ファイルを保存する（CLI が書くファイルは base_content との差分で最新へ重ねる） */
  "PUT /api/projects/:projectId/ai-config/file": route<
    { path: string; content: string; base_hash: string | null; base_content?: string },
    AiConfigSaveResult,
    WorkdirQuery
  >({ workdir: true }),
  /** AI の設定ファイルを新しく作る（空で作る・JSON は {}・覚えたリンクならリンクを作り直す・スキル等はフォルダごと） */
  "POST /api/projects/:projectId/ai-config/create": route<
    { path: string; folder_name?: string },
    AiConfigCreateResult,
    WorkdirQuery
  >({ status: 201, workdir: true }),
  /** AI の設定ファイルを消す（リンクはリンクだけ・すべてのプロジェクトは写しへ・このプロジェクトはゴミ箱へ） */
  "DELETE /api/projects/:projectId/ai-config/file": route<never, AiConfigDeleteResult, FileQuery>({ workdir: true }),
  /** 前の中身の写しの一覧（新しい順） */
  "GET /api/projects/:projectId/ai-config/snapshots": route<never, { snapshots: AiConfigSnapshotMeta[] }, FileQuery>({ workdir: true }),
  /** 前の中身の写しの中身を読む */
  "GET /api/projects/:projectId/ai-config/snapshot": route<never, AiConfigSnapshotContent, SnapshotQuery>({ workdir: true }),
  /** 前の中身の写しから戻す */
  "POST /api/projects/:projectId/ai-config/restore": route<{ path: string; id: string }, AiConfigRestoreResult, WorkdirQuery>({ workdir: true }),
} as const satisfies Contract;
