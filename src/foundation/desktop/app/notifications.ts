// Mac の通知（メインプロセスの Notification）。画面を読み込み直しても・Kickoff を終えても通知センターに残り、押すとそのチャットを開く
import { Notification, shell } from "electron";
import type { Notice, NotifyRequest, NotifyResult } from "@shared/foundation/ipc";
import { mainWindow, showMainWindow } from "@/foundation/desktop/app/window";
import { sendEvent, type IpcHandlers } from "@/foundation/desktop/ipc/register";
import { dockIconBase, setDockIcon } from "./dockIcon";
import { chatOfNotificationId, ciOfNotificationId, notificationIdOf, projectOfNotificationId } from "./notificationIds";

/**
 * 押したときの知らせを受けるために参照を持っておく通知の数。参照をなくした通知は通知センターから消えるので、
 * 新しいものから順にこの数だけ残す
 */
const KEEP = 50;

/** 通知の「show」「failed」を待つ上限（どちらも来なくても画面を待たせない） */
const SHOW_TIMEOUT_MS = 5000;

/** 長すぎる文は切る（通知センターでは収まらない） */
const TITLE_MAX = 200;
const BODY_MAX = 500;

/** Mac の「システム設定 → 通知」 */
const NOTIFICATION_SETTINGS_URL = "x-apple.systempreferences:com.apple.Notifications-Settings.extension";

/** 押したときの知らせを受けるために参照を持っている通知（新しいものから KEEP 件） */
const live: Notification[] = [];

/** 押したら Kickoff を前に出し、チャットのものなら画面にそのチャットを、CI のものならその実行を、プロジェクトのものならそのチャットの一覧を開かせる */
function keep(n: Notification) {
  live.push(n);
  if (live.length > KEEP) live.shift();
  n.on("click", () => {
    const chat = chatOfNotificationId(n.id);
    if (chat) return openChatInMainWindow(chat.projectId, chat.chatId);
    const project = projectOfNotificationId(n.id);
    if (project) {
      if (showMainWindow(`#/projects/${project.projectId}/chats`)) sendEvent(mainWindow()?.webContents, "notifications", "onOpenProject", project.projectId);
      return;
    }
    const ci = ciOfNotificationId(n.id);
    // ウィンドウがなければ（閉じた）、CI の画面の画面でウィンドウを作る（画面はまだ知らせを受けられない）
    if (!showMainWindow(ci ? `#/projects/${ci.projectId}/ci` : "")) return;
    if (ci) sendEvent(mainWindow()?.webContents, "notifications", "onOpenCi", ci.projectId, ci.runId);
  });
}

/**
 * そのチャットを開く（通知を押したとき・メニューバーで選んだとき）。ウィンドウがなければそのチャットの画面で作り（画面はまだ知らせを受けられない）、
 * あれば画面に開かせる
 */
export function openChatInMainWindow(projectId: number, chatId: number): void {
  if (showMainWindow(`#/projects/${projectId}/chats/${chatId}`)) sendEvent(mainWindow()?.webContents, "notifications", "onOpenChat", projectId, chatId);
}

/**
 * コアが決めた通知（チャットの完了・失敗・回答待ち・CI の失敗。出すか = だれも見ていないか・設定は、コアの通知の機能の center.ts が決める）を
 * Mac の通知で出す。コアのプロセスの知らせ notify で呼ぶ（app/coreHost.ts）
 */
export function notifyFromCore(notice: Notice): void {
  const { target: t } = notice;
  const target =
    t.kind === "chat"
      ? { chat: { projectId: t.project_id, chatId: t.chat_id } }
      : t.kind === "ci"
        ? { ci: { projectId: t.project_id, runId: t.run_id } }
        : { project: { projectId: t.project_id } };
  void show({ title: notice.title, body: notice.body, ...target });
}

/** メインが自分で決めた知らせ（コアが止まっていても出す。押したら Kickoff を前に出す） */
export const notifyFromMain = (title: string, body: string): void => void show({ title, body });

/** 通知（IPC の notifications。設定の「テスト通知を送る」・Mac の通知の設定・Dock のアイコン） */
export function notificationHandlers(setStateBadges: IpcHandlers["notifications"]["setStateBadges"]): IpcHandlers["notifications"] {
  // 前回までに出して、まだ通知センターに残っているものも、押したらそのチャットを開けるようにする
  void Notification.getHistory()
    .then((list) => list.slice(-KEEP).forEach(keep))
    .catch(() => undefined);

  return {
    notify: (_e, request) => show(request),
    openSettings: () => shell.openExternal(NOTIFICATION_SETTINGS_URL),
    // Dock のアイコンに状態の数を描く（Mac。描くのは画面。null で元に戻す）
    dockIconBase: () => dockIconBase(),
    setDockIcon: (e, dataUrl) => setDockIcon(e.sender, dataUrl),
    setStateBadges,
  };
}

/** 通知を出し、出せたか（Mac の設定で許可していなければ、その理由）を返す */
function show({ title, body, chat, ci, project }: NotifyRequest): Promise<NotifyResult> {
  if (!Notification.isSupported()) return Promise.resolve({ ok: false, error: "この環境では通知を使えません" });
  const n = new Notification({ id: notificationIdOf({ chat, ci, project }), title: title.slice(0, TITLE_MAX), body: body.slice(0, BODY_MAX), silent: false });
  keep(n);
  return new Promise((resolve) => {
    n.once("show", () => resolve({ ok: true }));
    n.once("failed", (_e, error: string) => resolve({ ok: false, error }));
    setTimeout(() => resolve({ ok: true }), SHOW_TIMEOUT_MS);
    n.show();
  });
}
