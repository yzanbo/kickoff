// Mac の通知（メインプロセスの Notification。押すとそのチャットを開く）

/** 押したときに開くチャット */
export interface NotificationTarget {
  projectId: number;
  chatId: number;
}

/** 押したときに開く CI の実行（プロジェクトの CI の画面でその実行を開く） */
export interface CiNotificationTarget {
  projectId: number;
  runId: number;
}

/** 押したときに開くプロジェクト（そのプロジェクトのチャットの一覧） */
export interface ProjectNotificationTarget {
  projectId: number;
}

/** 出す通知 */
export interface NotifyRequest {
  title: string;
  body: string;
  /** 押したときに開くチャット（なければ Kickoff を前に出すだけ。テスト通知など） */
  chat?: NotificationTarget;
  /** 押したときに開く CI の実行（CI の失敗の知らせ） */
  ci?: CiNotificationTarget;
  /** 押したときに開くプロジェクトのチャットの一覧（スマホで頼んだ片付けで、チャットをアーカイブ・削除したとき） */
  project?: ProjectNotificationTarget;
}

/** 通知を出した結果（届かなかったら理由。Mac の設定で許可していないときなど） */
export type NotifyResult = { ok: true } | { ok: false; error: string };

/** 集計済みの状態だけを渡す。色が読めなかった項目は null。 */
export interface StateBadges {
  counts: { running: number; needsInput: number; unread: number };
  colors: { running: string | null; needsInput: string | null; unread: string | null };
}

/** コアが決めた知らせの、押したときに開くもの（チャット・CI の実行・プロジェクトのチャットの一覧） */
export type NoticeTarget = { kind: "chat"; project_id: number; chat_id: number } | { kind: "ci"; project_id: number; run_id: number } | { kind: "project"; project_id: number };

/** 何が起きたか（pr_cleanup = スマホで頼んだワークツリーの片付けが済んだ・失敗した） */
export type NoticeKind = "completed" | "failed" | "approval" | "ci_failed" | "ai_notice" | "pr_cleanup";

/** コアが決めた知らせ（この Mac の通知はメインプロセスが出し、スマホのプッシュは短い文だけを使う） */
export interface Notice {
  kind: NoticeKind;
  target: NoticeTarget;
  /** この Mac の通知の文（プロジェクト名・失敗の理由を含む） */
  title: string;
  body: string;
  /** スマホのプッシュの短い文（チャットの名前と状態だけ） */
  push: { title: string; body: string };
}
