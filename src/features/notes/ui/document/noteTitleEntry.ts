// 題名の書きかけを未保存の登録簿に出すときの決まり（部品の値と店を読まない）。題名だけを保存・破棄し、控えには残らない
import { stampOf } from "@shared/foundation/leave";
import type { SaveResult, UnsavedEntry } from "@/foundation/ui/document/unsaved";

/** いまの題名の欄 */
export interface NoteTitleNow {
  /** 欄に書いてある題名 */
  title: string;
  /** ファイルの名前どおりの題名 */
  savedTitle: string;
  /** 題名が変わっていれば名前を変える（変えられたか。中身は保存しない） */
  saveTitle(): Promise<boolean>;
}

/** 書きかえた題名か（空にした題名は、書きかけに数えない） */
export const titleChanged = ({ title, savedTitle }: Pick<NoteTitleNow, "title" | "savedTitle">): boolean => title.trim() !== "" && title.trim() !== savedTitle;

/**
 * now: いまの欄 / settled: 名前を変えた・捨てた題名（描き直しを待たずに、書きかけでないと答える） / show: 欄に入れる / rewrite: 書きかけとして欄に入れ直す
 */
export function noteTitleEntry(
  now: () => NoteTitleNow,
  settled: { current: string | null },
  { show, rewrite }: { show(title: string): void; rewrite(title: string): void },
): Pick<UnsavedEntry, "dirty" | "save" | "discard" | "stamp" | "step" | "exit" | "kept"> {
  return {
    dirty: () => titleChanged(now()) && now().title !== settled.current,
    save: async (): Promise<SaveResult> => ((await now().saveTitle()) ? { ok: true, hash: null } : { ok: false }),
    discard: () => {
      const { title: written, savedTitle } = now();
      settled.current = written;
      show(savedTitle);
      return () => rewrite(written);
    },
    stamp: () => stampOf(now().title.trim()),
    step: "name",
    exit: "ask",
    kept: () => false,
  };
}
