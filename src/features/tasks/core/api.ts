// タスクの機能がほかの機能に出す API と、受け取るもの（作るのは index.ts の createTasks）
import type { Project } from "@shared/projects/types";
import type { AiApi } from "@/features/ai/core/index";
import type { ChatApi } from "@/features/chat/core/index";
import type { NotesApi } from "@/features/notes/core/index";
import type { NotificationsApi } from "@/features/notifications/core/index";
import type { PaletteApi } from "@/features/palette/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import type { TasksOfWorktree } from "@/features/worktrees/core/index";
import type { RemovingWorktree } from "./branches/recorder";
import type { TaskWorktreesSource } from "./closing/index";
import type { TaskGitHubSource } from "./githubStates";
import type { TaskProjectHold } from "./projectHolds";

/** ほかの機能（assemble 経由の worktrees 削除連携）に出す API */
export interface TasksApi {
  onWorktreeRemoved(projectId: number): void;
  /** ワークツリーを消す直前（使っていたブランチを記録する。投げず、3 秒より長くは待たせない） */
  onBeforeWorktreeRemove(e: RemovingWorktree): Promise<void>;
  /** GitHub の紐づけの状態を聞く関数をつなぐ（github は tasks より下だが、組み立てが両方を作ったときだけつなぐ） */
  provideGitHub(source: TaskGitHubSource): void;
  /** ワークツリーを調べる・消す関数をつなぐ（片付けで使う。つながなければ、ワークツリーは「ない」として動く） */
  provideWorktrees(source: TaskWorktreesSource): void;
  /** ワークツリーにつながるタスク（使用容量の一覧。worktrees へは組み立てがつなぐ） */
  tasksOfWorktree: TasksOfWorktree;
  /** タスクの置き場をいま使えないプロジェクトを答える関数を足す（理由を返すと、置き場に触る操作・頼むボタン・AI の書き込みを断り、送信待ちの依頼を止める） */
  addProjectHold(hold: TaskProjectHold): void;
}

export interface TasksDeps {
  /** パスの :projectId の引き当てと、ノートの知らせのプロジェクトを引く。本体のフォルダを変えたときの登録先（記録した作業場所の付け替え） */
  projects: Pick<ProjectsApi, "param" | "store" | "afterRepoMove">;
  /** 新しいワークツリーのブランチの名前の案を 1 回だけ聞くプロバイダー */
  ai: Pick<AiApi, "providers">;
  /** ノートのフォルダ（タスクの置き場はその中の `_tasks/`）と、その中のものの操作・作る・移動とゴミ箱への追従・AI に読ませない場所・見つからないノートの探し直し */
  notes: Pick<NotesApi, "dirOf" | "files" | "onCreated" | "onMoved" | "onMovedAcross" | "onTrashed" | "hiddenDirs" | "addRelocator" | "addNameNotes" | "addTransferGuard" | "addFixedFolder" | "addPlanExclusion">;
  /**
   * チャットを読む・知らせ直す店と、アーカイブ・削除（chatRemover）・新しいチャットを作って送る関数・チャットに添えるタスク・送るたびの指示の登録先・送信直前照合ゲート登録先。
   * 予約中のタスクの、前の作業を頼まれたチャットの自動の再開を保留にする登録先。作業中（runner）と回答待ち（approvals）はロックを決める
   */
  chat: Pick<ChatApi, "store" | "runner" | "approvals" | "chatRemover" | "startNewChat" | "provideTaskOf" | "provideTaskLinker" | "registerQueueGate" | "provideResumeHold" | "addTurnContributor" | "onForget">;
  /** チャットをほかのプロジェクトへ移した（タスクとのつながりを外す）・作業場所を移した（ブランチを記録する） */
  workplaceMove: Pick<WorkplaceMoveApi, "onProjectMoved" | "onMoved">;
  /** 作業の終わりの通知に添える行の登録先（AI が実装後レビュー待ち・実装後レビュー確認・実装後レビュー修正済みへ移したタスク） */
  notifications: Pick<NotificationsApi, "addTurnNote">;
  /** Kickoff の中を探して開く AI のツール（下の palette。「タスク」の画面の 1 件を番号で引くものを登録する） */
  palette: Pick<PaletteApi<Project>, "addAiItems">;
}
