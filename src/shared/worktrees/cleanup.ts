// ワークツリーの後片付け（消したあと裏で進める手順）の形。すぐ済ませる手順で消えたことにし、時間のかかるものだけをコアが裏で続ける。
// GitHub 側のブランチだけを消すとき（手元にはもう何もない）も同じ形で進める
import { baseName } from "@shared/foundation/path";

/**
 * 後片付けの手順（並びが進める順）。docker = Kickoff が割り当てた組のコンテナとデータを消す / remote = GitHub 側のブランチを消す（頼まれたときだけ。PR がマージ済みかを、消す直前に確かめ直す）/
 * pull = 本体を最新にする（PR がマージされたあとの片付け）/ trash_copy = 外付けのディスクの隠しフォルダから Mac 内のゴミ箱へ写す
 */
export const WORKTREE_CLEANUP_STEPS = ["docker", "remote", "pull", "trash_copy"] as const;
export type WorktreeCleanupStep = (typeof WORKTREE_CLEANUP_STEPS)[number];

/** 手順の呼び名（トースト・失敗のダイアログ・次の起動の「できなかった」） */
export const WORKTREE_CLEANUP_STEP_LABELS: Record<WorktreeCleanupStep, string> = {
  docker: "コンテナとデータを消す",
  remote: "GitHub 側のブランチを消す",
  pull: "本体を最新にする",
  trash_copy: "ゴミ箱へ移す",
};

/** できなかった手順と理由 */
export interface WorktreeCleanupError {
  step: WorktreeCleanupStep;
  message: string;
}

/** 後片付け 1 件（消したワークツリーごと。GitHub 側のブランチだけを消すなら、そのブランチごと）。path と branch のどちらかは必ずある */
export interface WorktreeCleanupJob {
  /** 後片付けの ID（消す応答の cleanup_id と同じ） */
  id: string;
  project_id: number;
  /** 消したワークツリーの作業するフォルダ（チャットの worktree_path と同じ。GitHub 側のブランチだけを消すなら null） */
  path: string | null;
  branch: string | null;
  /** 消すのを頼んだウィンドウ（画面が消す頼みに付けた window_id。AI の後始末・付けなかったら null = メインのウィンドウに出す） */
  window_id: string | null;
  /** 進める手順（並びは WORKTREE_CLEANUP_STEPS の順） */
  steps: WorktreeCleanupStep[];
}

/** 片付けているもの（name はブランチ。ブランチのないワークツリーはフォルダの名前） */
export interface CleanupSubject {
  kind: "worktree" | "remote_branch";
  name: string;
}

export const cleanupSubjectOf = ({ path, branch }: Pick<WorktreeCleanupJob, "path" | "branch">): CleanupSubject =>
  path === null ? { kind: "remote_branch", name: branch ?? "" } : { kind: "worktree", name: branch ?? baseName(path) };

/** 片付けているものの呼び方（トースト・ダイアログ・チャットのお知らせ・重ねた頼みの断りの頭で同じ） */
export const cleanupSubjectText = ({ kind, name }: CleanupSubject): string => `${kind === "worktree" ? "ワークツリー" : "GitHub 側のブランチ"}「${name}」`;

/**
 * 後片付けの知らせ（SSE worktree_cleanup）。started → progress（手順が変わる・写した割合が進むたび）→ done / failed（全部の手順を試してから。できなかった手順と理由）。
 * progress は 0〜1（写す手順の割合。割合のない手順は null）。removed は後片付けがなく、すぐ済ませる手順で済んだ（この 1 つだけを知らせる。steps は空で、id はこの知らせだけのもの =
 * 消す応答の cleanup_id は null。応答を受けないウィンドウ（AI の後始末・頼んだウィンドウを閉じていた）が「消しました」を出すため）
 */
export type WorktreeCleanupEvent = WorktreeCleanupJob &
  (
    | { state: "removed" }
    | { state: "started" }
    | { state: "progress"; step: WorktreeCleanupStep; progress: number | null }
    | { state: "done" }
    | { state: "failed"; errors: WorktreeCleanupError[] }
  );

/** 終了の上限で打ち切って、できなかった後片付け（次の起動で知らせる。外付けから写す手順は次の起動で続きを写すので入れない） */
export interface WorktreeCleanupLeftover {
  /** 後片付けの ID */
  id: string;
  project_id: number;
  /** 消したワークツリー（GitHub 側のブランチだけなら null） */
  path: string | null;
  branch: string | null;
  /** 済ませられなかった手順 */
  steps: WorktreeCleanupStep[];
  /** 打ち切った時刻（ISO 8601） */
  created_at: string;
}

/** 後片付けの様子（GET /api/worktree-cleanups。動いているものと、前の終了で打ち切ってできなかったもの） */
export interface WorktreeCleanupStatus {
  running: WorktreeCleanupJob[];
  leftovers: WorktreeCleanupLeftover[];
}

/** ゴミ箱から外付けのディスクへ戻すときに写した割合（SSE worktree_restore_progress。0〜1） */
export interface WorktreeRestoreProgress {
  trash_id: string;
  project_id: number;
  /** 戻す先（ワークツリーの一番上のフォルダ） */
  path: string;
  progress: number;
}
