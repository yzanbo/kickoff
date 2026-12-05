// メニューバーの IPC の取り決め（window.kickoff の menubar。処理は src/features/notifications/desktop/menubar.ts）。
// 表の部品は @shared/foundation/ipc。全部を並べるのは src/app/shared/ipc.ts
import { event, invoke, type IpcTable } from "@shared/foundation/ipc";

/** メニューバーのメニューから開く画面（チャットは通知と同じ道 notifications.onOpenChat で開く） */
export type MenubarOpenTarget =
  /** ボード（projectId が null なら全プロジェクトのボード） */
  | { kind: "board"; projectId: number | null }
  /** 新しいチャット（共通のプロジェクトで始める） */
  | { kind: "newChat"; projectId: number }
  /** 設定のダイアログ（⌘, と同じ節） */
  | { kind: "settings" };

export const MENUBAR_IPC = {
  menubar: {
    /**
     * メニューで選んだ、まだ開いていない画面を受け取る（受け取ったら消える。なければ null）。
     * ウィンドウを作り直したばかりで画面が知らせを受けられないときも落とさないよう、画面は読み込んだときと onOpenRequested のたびに引く
     */
    takeOpenRequest: invoke<[], MenubarOpenTarget | null>(),
    /** メニューで画面を開くものが選ばれた（takeOpenRequest で中身を引く） */
    onOpenRequested: event<[]>(),
  },
} satisfies IpcTable;

type MenubarIpc = typeof MENUBAR_IPC;
declare module "@shared/foundation/ipc/contract" {
  interface IpcTableMap extends MenubarIpc {}
}
