// 未保存の登録簿: このウィンドウで開いている文書（ファイル・ノート・DB の表の変更など）が、自分の様子と保存のしかたをここに出す。
// ⌘⇧S（saveAll）・離れる前の確かめ（confirmLeave。どちらも leaveLocal.ts）・書きかけをすぐ残す（flushDrafts）が、置き場所を問わずここから読む
import { createContext, useContext } from "react";
import { dirtyFileElsewhere } from "@/foundation/ui/lib/desktopApp";
import { createCell, useCell } from "@/foundation/ui/store";
import type { LeaveExit, LeaveStep } from "@shared/foundation/leave";
import { isUnder } from "@shared/foundation/path";

/** 保存できたかと、保存したあとの指紋（指紋で比べない文書は null） */
export type SaveResult = { ok: true; hash: string | null } | { ok: false };

/** 開いている文書 1 つ（同じ文書を 2 か所で開けば、同じ key の項目が 2 つ） */
export interface UnsavedEntry {
  /** 文書の見分け（"<projectId>:<path>" など） */
  key: string;
  /** 置き場所（パネルの欄の名前など。離れる前の確かめで絞り込む） */
  surface: string;
  /** 確かめの文に出す名前（ファイルの名前など） */
  title: string;
  /** まだ保存していない書きかけがあるか */
  dirty(): boolean;
  /** 保存する（ほかで変わっていた・失敗したら ok: false）。済んだら、待たずに dirty が false になる（保存中に書き足した分があれば true のまま） */
  save(): Promise<SaveResult>;
  /** 書きかけを捨て、見えている中身も保存したものに戻す（離れる前の確かめで「保存しない」を選んだとき）。返す関数は、仕事に失敗したときに書きかけを戻す（戻せないものは返さない） */
  discard(): (() => void) | void;
  /** いまの文の見分け（shared の leave.ts の stampOf。答えたあとの書き足しと、2 か所の文の違いを見る。文で比べられないものは、開いた所ごとに違う値） */
  stamp(): string;
  /** 離れる前の確かめで保存する順 */
  step: LeaveStep;
  /** アプリを終えるとき: ask = 聞く / keep = 控えに残るので聞かない */
  exit: LeaveExit;
  /** 聞けない終わり方のとき、いまの文が控えに残っているか（待っている入力は、残してから答える） */
  kept(): boolean;
  /** ほかの所で同じ文を保存した（hash は保存したあとの指紋）: 保存済みにそろえる（同じ文書を 2 か所で開ける種類だけ） */
  settle?(hash: string): void;
  /** 控えを、いまの文で書き直す（同じ文書を開いたほかの所が、捨てて控えを消したあと。残す文書だけ） */
  rekeep?(): void;
  /** 書きかけを待たずに残す（残す文書だけ。ウィンドウを閉じる前・pagehide） */
  flush?(): void;
  /** 置いたタブ（パネルの欄のキーとタブのキー。タブの「●」・閉じる前の確かめが引く） */
  tab?: string;
  /** 作業場所の中のファイル（root = 作業場所の見分け workplaceKey。名前の変更・ゴミ箱・置換の前の確かめが dirtyAnywhere で引く） */
  file?: { root: string; path: string };
}

/** 入れ物（プロジェクトの画面など）が中の文書に渡す置き場所の名前（離れる前にその名前で聞く） */
export const UnsavedSurfaceContext = createContext<string | null>(null);

/** 中の文書が出す置き場所の名前（入れ物が渡していればそれ、なければ fallback） */
export const useUnsavedSurface = (fallback: string): string => useContext(UnsavedSurfaceContext) ?? fallback;

const entries = createCell<readonly UnsavedEntry[]>([]);

/** いま開いている文書（離れる前の確かめが並べる） */
export const unsavedEntries = (): readonly UnsavedEntry[] => entries.get();

/** 開いている文書を出す（やめるときは返り値を呼ぶ） */
export function registerUnsaved(entry: UnsavedEntry): () => void {
  entries.set((list) => [...list, entry]);
  return () => entries.set((list) => list.filter((e) => e !== entry));
}

/** 書きかけの有無が変わったことを知らせる（useHasUnsaved が読み直す。開いた・閉じたものの一覧は変わらない） */
export function notifyUnsavedChange(): void {
  entries.set((list) => [...list]);
}

/** filter に当てはまる文書に、まだ保存していない書きかけがあるか（いまの値） */
export const hasUnsaved = (filter: (entry: UnsavedEntry) => boolean): boolean => entries.get().some((e) => filter(e) && e.dirty());

/** hasUnsaved を描く中で読む（書きかけの有無が変わると描き直す。タブの「●」） */
export function useHasUnsaved(filter: (entry: UnsavedEntry) => boolean): boolean {
  return useCell(entries, (list) => list.some((e) => filter(e) && e.dirty()));
}

// 開いた・閉じた・書きかけの有無が変わったときに呼ぶ（描く所の外から見る。やめるときは返り値を呼ぶ）
export const onUnsavedChange = (listener: () => void): (() => void) => entries.subscribe(listener);

const sameItems = (a: readonly UnsavedEntry[], b: readonly UnsavedEntry[]) => a.length === b.length && a.every((e, i) => e === b[i]);

/** 開いている文書のうち filter に当てはまるもの（開く・閉じると描き直す。書きかけの有無では描き直さない） */
export function useUnsaved(filter: (entry: UnsavedEntry) => boolean): readonly UnsavedEntry[] {
  return useCell(entries, (list) => list.filter(filter), sameItems);
}

/** このウィンドウで開いている、作業場所のファイル・フォルダ（paths のどれか。"" は全部）の中の、書きかけのあるファイル（置き場所を問わない。なければ null） */
export function dirtyUnder(root: string, paths: readonly string[]): string | null {
  for (const e of entries.get()) {
    const at = e.file?.root === root ? e.file.path : null;
    if (at !== null && paths.some((path) => isUnder(at, path)) && e.dirty()) return at;
  }
  return null;
}

/** dirtyUnder を、ほかのウィンドウでも探す（名前の変更・ゴミ箱・置換の前の確かめ） */
export const dirtyAnywhere = async (root: string, paths: string[]): Promise<string | null> => dirtyUnder(root, paths) ?? (await dirtyFileElsewhere(root, paths));

/** 開いている文書の書きかけを、待たずに残す（別ウィンドウを閉じて右の欄で開き直す前・pagehide） */
export function flushDrafts(): void {
  for (const entry of entries.get()) entry.flush?.();
}
