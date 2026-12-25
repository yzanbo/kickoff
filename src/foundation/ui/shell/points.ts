// 殻の拡張点: アプリの根に置く物（appHosts）・ステータスバーの項目（statusBarItems）・アプリのダイアログ（AppDialogMap・openAppDialog）。
// ダイアログの種類と開くときに渡すものは、持ち主の機能が declare module "@/foundation/ui/shell/points" で AppDialogMap に足す
import type { ComponentType, ReactNode } from "react";
import { definePoint, type LazyPart } from "@/foundation/ui/points";
import { createSignal } from "@/foundation/ui/store";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";

/** ステータスバーの項目 */
export interface StatusBarItem {
  id: string;
  side: "start" | "end";
  order: number;
  /** いまのプロジェクトを受ける */
  Item: LazyPart<{ projectId: number | undefined }> | ComponentType<{ projectId: number | undefined }>;
  /** この項目を隠しているときに代わりに出すもの */
  Fallback?: ComponentType;
  when?(): boolean;
}
/** ステータスバーの項目（key は id、order で並べる） */
export const statusBarItems = definePoint<StatusBarItem>("statusBarItems", { key: (i) => i.id, order: (a, b) => a.order - b.order });

/** 機能が足していくアプリのダイアログの表（キーが種類、値が開くときに渡すもの。渡すものがなければ null） */
export interface AppDialogMap {}
type AppDialogId = keyof AppDialogMap & string;
/** ダイアログを開く頼み */
export type AppDialogRequest = { [K in AppDialogId]: { id: K; detail: AppDialogMap[K] } }[AppDialogId];

/** アプリのダイアログの部品が受けるもの */
export interface AppDialogProps {
  detail: unknown;
  onClose(): void;
}

/** アプリの根に置く物 */
interface AppHostBase {
  id: string;
  windows: "main" | "popout" | "both";
  /** 根に置く部品（ダイアログの受け手・知らせ）。並びは order（ドラッグ領域より後ろに置くものは大きい数） */
  Host?: ComponentType;
  /** 殻の中身を包むもの（外部リンクの開き先など） */
  Provider?: ComponentType<{ children: ReactNode }>;
  /** アプリのダイアログ（openAppDialog(id) で開く。detail は開くときに渡したもの） */
  dialog?: { id: AppDialogId; Dialog: LazyPart<AppDialogProps> | ComponentType<AppDialogProps> };
  order?: number;
}
// 殻の中で動かす全体の副作用は、どちらか 1 つだけ:
// start = 見張りを始める関数（返す関数で止める）。React の値（hook）を使わないなら、こちら / useEffect = 殻の中で呼ぶ hook。React の値が要るときだけ
type HostWork = { start?: () => (() => void) | void; useEffect?: never } | { start?: never; useEffect?: () => void };
export type AppHost = AppHostBase & HostWork;
/** アプリの根に置く物（key は id、order で並べる） */
export const appHosts = definePoint<AppHost>("appHosts", { key: (h) => h.id, order: (a, b) => (a.order ?? 0) - (b.order ?? 0) });

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウでアプリのダイアログを開く（別ウィンドウの中から開いた設定・⌘⇧A・新しいプロジェクトなど。openAppDialog） */
    appDialog: { id: string; detail: unknown };
  }
}

/** このウィンドウで頼んだダイアログ（メインのウィンドウの殻が受ける） */
const appDialogRequested = createSignal<AppDialogRequest>();
/** このウィンドウで開いているアプリのダイアログを閉じる頼み */
const appDialogCloseRequested = createSignal<AppDialogId>();

/** アプリのダイアログを閉じる */
export function closeAppDialog(id: AppDialogId): void {
  appDialogCloseRequested.emit(id);
}

/** アプリのダイアログを閉じる頼みを受ける */
export function onAppDialogCloseRequested(fn: (id: AppDialogId) => void): () => void {
  return appDialogCloseRequested.subscribe(fn);
}

/** 渡すものがない（値が null の）ダイアログは種類だけで開く */
type DetailArgs<K extends AppDialogId> = AppDialogMap[K] extends null ? [] : [detail: AppDialogMap[K]];

/** そのダイアログを別ウィンドウにも置くか（置くもの = ⌘K・⇧⌘A・全文検索は、別ウィンドウの上に開く） */
const hostedInPopouts = (id: string): boolean => appHosts.items().some((h) => h.dialog?.id === id && h.windows !== "main");

/** アプリのダイアログを開く（別ウィンドウに置かないダイアログは、メインのウィンドウへ送って開く。中身はウィンドウをまたげる値だけ） */
export function openAppDialog<K extends AppDialogId>(id: K, ...args: DetailArgs<K>): void {
  const detail = args.length > 0 ? args[0] : null;
  if (isPopoutWindow() && !hostedInPopouts(id)) postToMainWindow("appDialog", { id, detail }, { show: "over" });
  else appDialogRequested.emit({ id, detail } as AppDialogRequest);
}

/**
 * 殻: このウィンドウで頼まれたダイアログを受ける（やめるときは返り値を呼ぶ）。fromPopouts: 別ウィンドウから送られたものも受ける（メインのウィンドウ。
 * 知らせはどのウィンドウにも届くので、別ウィンドウは受けない）
 */
export function onAppDialogRequested(handler: (request: AppDialogRequest) => void, { fromPopouts = true }: { fromPopouts?: boolean } = {}): () => void {
  const offLocal = appDialogRequested.subscribe(handler);
  if (!fromPopouts) return offLocal;
  const offWindow = onWindowMessage("appDialog", (m) => handler(m as AppDialogRequest));
  return () => {
    offLocal();
    offWindow();
  };
}
