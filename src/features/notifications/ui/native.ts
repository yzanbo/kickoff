// notifications が window.kickoff を読む所（Mac のアプリの中だけ: Mac の通知・押したときの知らせ・Dock のアイコン）
import type { NotifyRequest, NotifyResult, StateBadges } from "@shared/foundation/ipc";
import type { MenubarOpenTarget } from "@shared/notifications/ipc";

/** Mac の通知を出せるか（Mac のアプリの中だけ。ブラウザで開いた画面の通知は Web Push を作るまで出さない） */
export const canNotify = () => window.kickoff !== undefined;

/** Mac の通知を出す（テスト通知。Mac のアプリの外なら出せなかった結果） */
export const notify = (request: NotifyRequest): Promise<NotifyResult> => window.kickoff?.notifications.notify(request) ?? Promise.resolve({ ok: false, error: "Mac のアプリの外です" });

/** Mac の「システム設定 → 通知」を開く */
export const openNotificationSettings = () => void window.kickoff?.notifications.openSettings();

/** Dock の元のアイコンの PNG の data URL（Mac のアプリの外・取れなければ null） */
export const getDockIconBase = (): Promise<string | null> => window.kickoff?.notifications.dockIconBase() ?? Promise.resolve(null);

/** Dock のアイコンを差し替える（PNG の data URL）。null で元のアイコンに戻す */
export const setDockIcon = (dataUrl: string | null) => window.kickoff?.notifications.setDockIcon(dataUrl);

/** ローカル連携用の件数。Dock の下地や描画の状態によらない */
export const setStateBadges = (badges: StateBadges) => window.kickoff?.notifications.setStateBadges(badges);

/** Mac の通知が押された（チャット・CI の実行・プロジェクトのチャットの一覧）を受ける。やめるときは返り値を呼ぶ */
export function onNotificationClick(handlers: {
  chat: (projectId: number, chatId: number) => void;
  ci: (projectId: number, runId: number) => void;
  project: (projectId: number) => void;
}): () => void {
  const offChat = window.kickoff?.notifications.onOpenChat(handlers.chat);
  const offCi = window.kickoff?.notifications.onOpenCi(handlers.ci);
  const offProject = window.kickoff?.notifications.onOpenProject(handlers.project);
  return () => {
    offChat?.();
    offCi?.();
    offProject?.();
  };
}

/** メニューバーのメニューで選んだ、まだ開いていない行き先を引く（受け取ったら消える。Mac のアプリの外・なければ null） */
export const takeMenubarOpenRequest = (): Promise<MenubarOpenTarget | null> => window.kickoff?.menubar.takeOpenRequest() ?? Promise.resolve(null);

/** メニューバーのメニューで画面を開くものが選ばれたのを受ける。やめるときは返り値を呼ぶ */
export const onMenubarOpenRequested = (fn: () => void): (() => void) => window.kickoff?.menubar.onOpenRequested(fn) ?? (() => {});
