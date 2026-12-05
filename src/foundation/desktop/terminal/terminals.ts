import { dialog, type BrowserWindow, type WebContents } from "electron";
import type { IpcHandlers } from "@/foundation/desktop/ipc/register";
import { createRendererLifetimeWatcher } from "@/foundation/desktop/app/rendererLifetime";

/**
 * この Mac の画面の内蔵ターミナル（パネルのタブ）の、画面の生き死にの見張り。シェルはコアで動き、画面はコアの API
 * （POST /api/terminals・GET /api/terminals/:key/ws。スマホと同じ WebSocket）で直接つなぐので、出力はメインプロセスを通らない。
 * 画面は持ち主の印（wc:<WebContents の ID>）を IPC の terminal.owner でもらってシェルに付け、その画面が消えた・読み込み直したら、
 * メインがコアにその持ち主のシェルを止めさせる（タブの記録は画面と一緒に消えるので、残すと止められなくなる）
 */

/** コアのシェルを持ち主ごとに止める・数える（コアの RPC。起動するまではシェルがない） */
interface TerminalCore {
  closeOwnedBy(owner: string): void;
  countOwnedBy(owner: string): Promise<number>;
}

let core: TerminalCore = { closeOwnedBy: () => {}, countOwnedBy: async () => 0 };

/** コアのシェルを止める・数える関数を渡す（index.ts がコアを起動したあと） */
export function setTerminalCore(next: TerminalCore) {
  core = next;
}

/** 画面ごとの持ち主の印 */
const ownerOf = (wc: WebContents) => `wc:${wc.id}`;

const watchOwner = createRendererLifetimeWatcher((owner) => core.closeOwnedBy(ownerOf(owner)));

/** 内蔵ターミナル（IPC の terminal）。持ち主の印を返し、その画面を見張り始める */
export const terminalHandlers: IpcHandlers["terminal"] = {
  owner: (e) => {
    watchOwner(e.sender);
    return ownerOf(e.sender);
  },
};

/**
 * 画面を読み込み直してよいか: そのウィンドウのターミナルは、動いているコマンドごと全部止まるので、あれば先に聞く
 * （数えられないとき = コアが応えないときも聞く）。メニューの「Kickoff の画面を読み込み直す」が使う
 */
export async function confirmReload(win: BrowserWindow): Promise<boolean> {
  const shells = await core.countOwnedBy(ownerOf(win.webContents)).catch(() => null);
  if (shells === 0) return true;
  if (win.isDestroyed()) return false;
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    message: "Kickoff の画面を読み込み直しますか？",
    detail: `このウィンドウのターミナル${shells === null ? "" : `（${shells} 個）`}は、動いているコマンドごと止まります。`,
    buttons: ["読み込み直す", "やめる"],
    defaultId: 0,
    cancelId: 1,
  });
  return response === 0 && !win.isDestroyed();
}
