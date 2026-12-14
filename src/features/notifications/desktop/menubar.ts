// メニューバーの項目の部品（メイン）: コアから届いた材料（notifications.menubar）で補助コマンドへの指示を作って送り、メニューで選ばれたことを行う。
// 何を出すかは menubarCommand.ts、描くのは補助コマンド（native/kickoff-menubar）、起動と話す関数は foundation/desktop/app/statusTray.ts
import { app } from "electron";
import type { MenubarSnapshot } from "@shared/notifications/menubar";
import type { MenubarHelperMenuItem, MenubarHelperOpenMenu } from "@shared/notifications/menubarHelper";
import type { MenubarOpenTarget } from "@shared/notifications/ipc";
import { MENUBAR_HELPER } from "@/foundation/desktop/app/environment";
import { openChatInMainWindow } from "@/foundation/desktop/app/notifications";
import { createOpenRequest } from "@/foundation/desktop/app/openRequest";
import { startupLog } from "@/foundation/desktop/app/startupLog";
import { createStatusTray, type StatusTray } from "@/foundation/desktop/app/statusTray";
import { mainWindow, showMainWindow } from "@/foundation/desktop/app/window";
import { sendEvent } from "@/foundation/desktop/ipc/register";
import { defineDesktopPart } from "@/foundation/desktop/parts";
import { menubarActionOf, type MenubarAction } from "./menubarActions";
import { menubarCommand } from "./menubarCommand";
import { menubarArgs } from "./ipcArgs";

/**
 * ほかの機能がメニューバーのメニューに足す行（会議の録音中の行・始める入れ子のメニューなど）。上の機能が作り、src/app/desktop が渡す。
 * 材料はコアの notifications.menubar の外（メインが持つ様子）なので、変わったら知らせてもらって描き直す
 */
export interface MenubarContribution {
  /** 足す機能の名前（行の ID を包む。ほかの機能と重ねない） */
  source: string;
  /** いま出す行（メニューの先頭 = チャットの一覧の前。id はこの機能の中で選ばれた行を見分けるもの。空なら出さない） */
  items(): MenubarHelperMenuItem[];
  /** 行が選ばれた（id は items で付けたもの） */
  select(id: string): void;
  /**
   * 行が変わったら呼ぶ関数と、メニューを開く関数を受ける（補助コマンドを起こすときに 1 回だけ渡す。開くのは、
   * 会議の録音をキーから始められず、メニューから置き場所を選んでもらうときなど。補助コマンドがなければ何もしない）
   */
  watch(changed: () => void, openMenu: () => void): void;
}

export interface MenubarDesktopDeps {
  /** 「アップデートを確認…」（updates の checkUpdatesFromMenu。updates は上の機能なので src/app/desktop が渡す） */
  checkForUpdates(): void;
  /** ほかの機能が足す行（並び順に出す） */
  contributions: readonly MenubarContribution[];
}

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

  const render = () => {
    if (!tray) return;
    const contributed = deps.contributions.map((c) => ({ source: c.source, items: c.items() }));
    tray.show(menubarCommand({ snapshot, update, dev: !app.isPackaged, contributed }));
  };

  // メニューは補助コマンド（別のアプリ）のものなので、選んでも Kickoff は前に来ない。前に出すのはウィンドウを出す showMainWindow
  const run = (action: MenubarAction) => {
    switch (action.kind) {
      case "openChat":
        return openChatInMainWindow(action.projectId, action.chatId);
      case "board":
      case "newChat":
      case "settings":
        // 画面に開かせるもの（ウィンドウがなければ作り、読み込んだ画面が引く）。選べることと行き先は同じ形
        return openRequest.request(action);
      case "open":
        return void showMainWindow();
      case "checkUpdates":
        return deps.checkForUpdates();
      case "quit":
        // 作業中のチャットがあれば確かめる流れ（shutdown.ts）はそのまま
        return app.quit();
      case "contributed": {
        const source = deps.contributions.find((c) => c.source === action.source);
        if (source) return source.select(action.id);
        return startupLog(`メニューバーで、足した機能の分からない行が選ばれました: ${action.source}`);
      }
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
      const openMenu = () => tray?.post({ type: "openMenu" } satisfies MenubarHelperOpenMenu);
      for (const contribution of deps.contributions) contribution.watch(render, openMenu);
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
