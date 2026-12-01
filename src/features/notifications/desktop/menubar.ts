// メニューバーの項目の部品（メイン）: コアから届いた材料（notifications.menubar）で補助コマンドへの指示を作って送り、メニューで選ばれたことを行う。
// 何を出すかは menubarCommand.ts、描くのは補助コマンド（native/kickoff-menubar）、起動と話す口は foundation/desktop/app/statusTray.ts
import { app } from "electron";
import type { MenubarSnapshot } from "@shared/notifications/menubar";
import type { MenubarOpenTarget } from "@shared/notifications/ipc";
import { MENUBAR_HELPER } from "@/foundation/desktop/app/environment";
import { createOpenRequest } from "@/foundation/desktop/app/openRequest";
import { startupLog } from "@/foundation/desktop/app/startupLog";
import { createStatusTray, type StatusTray } from "@/foundation/desktop/app/statusTray";
import { mainWindow, showMainWindow } from "@/foundation/desktop/app/window";
import { sendEvent } from "@/foundation/desktop/ipc/register";
import { defineDesktopPart } from "@/foundation/desktop/parts";
import { menubarActionOf, type MenubarAction } from "./menubarActions";
import { menubarCommand } from "./menubarCommand";
import { menubarArgs } from "./ipcArgs";

export interface MenubarDesktopDeps {
  /** 「アップデートを確認…」（updates の checkUpdatesFromMenu。updates は上の機能なので src/app/desktop が渡す） */
  checkForUpdates(): void;
}

/**
 * Kickoff を前に出す。メニューは補助コマンド（別のアプリ）のものなので、選んでも Kickoff は前に来ない。
 * 窓を作り直したばかりのとき（showMainWindow が false）も、出てきた窓が手前に来るよう先に Kickoff を前にしておく
 */
const bringToFront = () => app.focus({ steal: true });

/** メニューバーの部品と、終了が決まったときに補助コマンドを止める close */
export function createMenubarDesktop(deps: MenubarDesktopDeps) {
  let tray: StatusTray | null = null;
  /** 最後に届いた材料（届く前は null） */
  let snapshot: MenubarSnapshot | null = null;
  /** 知らせる新しい版（なければ null。updates の様子を src/app/desktop が setUpdate で渡す） */
  let update: { version: string } | null = null;
  /** メニューで選んだ、画面がまだ受け取っていない行き先（画面が takeOpenRequest で引く） */
  const openRequest = createOpenRequest<MenubarOpenTarget>({
    show: () => showMainWindow(),
    notify: () => sendEvent(mainWindow()?.webContents, "menubar", "onOpenRequested"),
  });

  const render = () => tray?.show(menubarCommand({ snapshot, update, dev: !app.isPackaged }));

  /** 画面に行き先を開かせる（窓がなければ作り、読み込んだ画面が引く） */
  const openInWindow = (target: MenubarOpenTarget) => {
    openRequest.request(target);
    bringToFront();
  };

  const run = (action: MenubarAction) => {
    switch (action.kind) {
      case "openChat": {
        // 通知を押したときと同じ道（foundation/desktop/app/notifications.ts）: 窓がなければそのチャットの画面で作り、あれば画面に開かせる
        const opened = showMainWindow(`#/projects/${action.projectId}/chats/${action.chatId}`);
        if (opened) sendEvent(mainWindow()?.webContents, "notifications", "onOpenChat", action.projectId, action.chatId);
        bringToFront();
        return;
      }
      case "board":
        return openInWindow({ kind: "board", projectId: action.projectId });
      case "newChat":
        return openInWindow({ kind: "newChat", projectId: action.projectId });
      case "settings":
        return openInWindow({ kind: "settings" });
      case "open":
        showMainWindow();
        return bringToFront();
      case "checkUpdates":
        deps.checkForUpdates();
        return bringToFront();
      case "quit":
        // 作業中のチャットがあれば確かめる流れ（shutdown.ts）はそのまま
        return app.quit();
    }
  };

  const part = defineDesktopPart({
    name: "menubar",
    ipc: {
      menubar: {
        takeOpenRequest: async () => openRequest.take(),
      },
    },
    argSchemas: menubarArgs,
    // コアを作るのは whenReady のあとなので、ここで補助コマンドを起動できる（コアの準備を待たずに K だけ先に出す）
    connectCore(core) {
      if (process.platform !== "darwin") return;
      tray = createStatusTray({
        helper: MENUBAR_HELPER,
        onMessage(message) {
          const action = menubarActionOf(message);
          if (action) run(action);
          else startupLog(`メニューバーの補助コマンドから知らない出来事が届きました: ${JSON.stringify(message).slice(0, 200)}`);
        },
        log: startupLog,
      });
      core.on("notifications.menubar", (next) => {
        snapshot = next;
        render();
      });
      render();
    },
  });

  return {
    part,
    /** 知らせる新しい版が変わった（null = なし）。補助コマンドを起こす前に届いても、起こしたときに描く */
    setUpdate(version: string | null) {
      if ((update?.version ?? null) === version) return;
      update = version === null ? null : { version };
      render();
    },
    /** 終了が決まったら補助コマンドを止める（registerShutdown の片付けから呼ぶ。止めないでも Kickoff が終われば補助コマンドも終わる） */
    close: async () => tray?.close(),
  };
}
