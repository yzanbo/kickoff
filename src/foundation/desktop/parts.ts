// メインプロセスの部品の形（土台の部品と機能の desktop/index.ts が出し、src/app/desktop/index.ts が mergeParts で並べて土台へ渡す。土台は機能を読まない）
import type { MenuItemConstructorOptions } from "electron";
import type { CoreProcess, HostHandlers } from "@/foundation/desktop/app/coreProcess";
import type { QuitCheck } from "@/foundation/desktop/app/quitConfirm";
import type { IpcArgSchemas, IpcHandlers } from "@/foundation/desktop/ipc/register";

/** メインの部品（土台・コアの状態の知らせ・機能） */
export interface DesktopPart {
  name: string;
  /** その部品の IPC の処理（まとまり → 名前 → 処理） */
  ipc?: Partial<IpcHandlers>;
  /** IPC の引数の形（zod。ipc と同じまとまり。型と zod の一致は各 ipcArgs の Same で確かめる） */
  argSchemas?: Partial<IpcArgSchemas>;
  /** アプリのメニューの「ヘルプ」に足す項目 */
  menu?: MenuItemConstructorOptions[];
  /** アプリのメニューの「Kickoff」（アプリの名前のメニュー）の「Kickoff について」の下に足す項目 */
  appMenu?: MenuItemConstructorOptions[];
  /** コア → メインの RPC の処理（browser.* など） */
  hostMethods?: Partial<HostHandlers>;
  /** 終える前に聞くもの（⌘Q などで、作業中のチャットのあとに並び順に聞く。shutdown.ts） */
  quitChecks?: QuitCheck<CoreProcess>[];
  /** 起動の初め、ウィンドウを作る前に呼ぶ（webview の守り・見張りなど） */
  start?(): void;
  /** コアのプロセスを作ったら呼ぶ（コアからの知らせを受ける） */
  connectCore?(core: CoreProcess): void;
  /** 画面を読み込む前に済ませること（ウィンドウは作ってあり、読み込みだけ待たせる。画面の HTTP キャッシュを消すなど） */
  beforeLoad?(): Promise<void>;
  /** コアの準備ができ、画面のセッションを置いたあとに呼ぶ */
  ready?(): void;
}

/** 部品を定める（渡した形のまま返す。ipc・hostMethods のまとまりの型を呼ぶ側が読めるように） */
export const defineDesktopPart = <P extends DesktopPart>(part: P): P => part;

/** 並べた部品を合わせたもの（start・connectCore・beforeLoad・ready は呼ぶ側が並び順に呼ぶ） */
export interface MergedParts {
  ipc: IpcHandlers;
  argSchemas: IpcArgSchemas;
  hostMethods: Partial<HostHandlers>;
  menu: MenuItemConstructorOptions[];
  appMenu: MenuItemConstructorOptions[];
  quitChecks: QuitCheck<CoreProcess>[];
}

/** 表を 1 つに合わせる（同じキーが 2 つの部品にあれば投げる = 起動のときに分かる） */
function mergeTables(parts: readonly DesktopPart[], pick: (p: DesktopPart) => object | undefined, what: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const owner = new Map<string, string>();
  for (const part of parts) {
    for (const [key, value] of Object.entries(pick(part) ?? {})) {
      const before = owner.get(key);
      if (before) throw new Error(`${what} の ${key} を ${before} と ${part.name} の 2 つが出しています`);
      owner.set(key, part.name);
      out[key] = value;
    }
  }
  return out;
}

/** 部品を並び順に合わせる（IPC のまとまり・引数の形・RPC の名前が重なれば投げる。メニューの項目と終える前に聞くものは並び順につなぐ）。全部のまとまりがそろったかは登録のときに確かめる */
export function mergeParts(parts: readonly DesktopPart[]): MergedParts {
  return {
    ipc: mergeTables(parts, (p) => p.ipc, "IPC のまとまり") as IpcHandlers,
    argSchemas: mergeTables(parts, (p) => p.argSchemas, "IPC の引数の形") as IpcArgSchemas,
    hostMethods: mergeTables(parts, (p) => p.hostMethods, "コアから呼ばれる受け手") as Partial<HostHandlers>,
    menu: parts.flatMap((p) => p.menu ?? []),
    appMenu: parts.flatMap((p) => p.appMenu ?? []),
    quitChecks: parts.flatMap((p) => p.quitChecks ?? []),
  };
}
