// チャットの中のファイル・変更を押したときに開く場所（ツールパネル / 別ウィンドウ）を決める
import type { FileOpenPlace } from "@/features/chat/ui";
import type { FileRef } from "./fileRefs";

/** 開く場所（toolPanel: ツールパネルのファイル・変更 / window: 別ウィンドウ） */
export type FileLinkPlace = FileOpenPlace;

/** 開く場所を決める材料 */
export interface FileLinkCan {
  /** 設定「ファイルを開く場所」 */
  setting: FileLinkPlace;
  /** そのプロジェクトでツールパネルのファイルに開けるか（共通のチャットは false） */
  toolPanelFiles: boolean;
  /** 別ウィンドウを開けるか（ブラウザから使っているときなどは false） */
  canWindow: boolean;
  /** ファイル・変更の別ウィンドウの中のリンクか（設定によらず別ウィンドウで開く） */
  alwaysWindow?: boolean;
}

/**
 * 押したときに開く場所を決める。
 * - 共通のチャット（toolPanelFiles = false）: 設定によらず別ウィンドウ。別ウィンドウを開けないときは null（開けない）。
 * - プロジェクトのチャット: 別ウィンドウを開けないときは設定によらずツールパネル。開ければ設定（ファイル・変更の別ウィンドウの中なら常に別ウィンドウ）に従う
 */
export function fileLinkPlaceOf({ setting, toolPanelFiles, canWindow, alwaysWindow = false }: FileLinkCan): FileLinkPlace | null {
  if (!toolPanelFiles) return canWindow ? "window" : null;
  if (!canWindow) return "toolPanel";
  return alwaysWindow || setting === "window" ? "window" : "toolPanel";
}

/** ファイルを開く関数 */
type OpenFile = (ref: FileRef) => void;

/** 右クリックのメニューの開き方の 1 項目 */
export interface FileOpenItem {
  place: FileLinkPlace | "scope";
  label: string;
  open: OpenFile;
}

/** 開く範囲の中のリンク（openInToolPanel は「ツールパネルのファイルで開く」と名指ししたときだけ使う。共通のチャットは null） */
export interface FileLinkScope {
  label: string;
  openInToolPanel: OpenFile | null;
}

/**
 * 右クリックのメニューに出す開き方の項目（並びのとおり。開けない場所は省く）: 開く範囲の中なら、その範囲と「ツールパネルのファイルで開く」。
 * 範囲の外なら、ツールパネルのファイルと別ウィンドウ（共通のチャットは別ウィンドウだけ、別ウィンドウを開けないときはツールパネルだけ）
 */
export function fileOpenItems({ scope, open, openInEditor, openInWindow }: { scope?: FileLinkScope; open: OpenFile; openInEditor: OpenFile | null; openInWindow: OpenFile | null }): FileOpenItem[] {
  const toolPanel = scope ? scope.openInToolPanel : openInEditor;
  return [
    ...(scope ? [{ place: "scope", label: `${scope.label}で開く`, open } as const] : []),
    ...(toolPanel ? [{ place: "toolPanel", label: "ツールパネルのファイルで開く", open: toolPanel } as const] : []),
    ...(openInWindow ? [{ place: "window", label: "別ウィンドウで開く", open: openInWindow } as const] : []),
  ];
}

/**
 * ファイル・変更の別ウィンドウで「ツールパネルのファイルで開く」の実行関数を決める。
 * 共通のチャット（common または noDock）にはツールパネルのファイルがないため、リンク一覧の読込中（links === undefined）も含めて常に null を返す
 */
export function resolveSideEditorOpener<T>({
  links,
  common,
  noDock,
  fallback,
}: {
  links: { openInEditor: ((ref: T) => void) | null } | undefined;
  common: boolean;
  noDock?: number;
  fallback: (ref: T) => void;
}): ((ref: T) => void) | null {
  if (common || noDock) return null;
  return links ? links.openInEditor : fallback;
}
