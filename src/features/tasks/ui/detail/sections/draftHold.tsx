import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { keepsOpen } from "./sectionFoldModel";

/** 書きかけの有無を、外側の入れ物（欄・回・リスト・行）へ知らせる */
type ReportDraft = (id: string, has: boolean) => void;

const DraftHoldContext = createContext<ReportDraft | null>(null);

/** 保存されない書きかけを持つ部品が呼ぶ（入れ物が閉じて中身が外れると消えるので、ある間は入れ物が自動では閉じない） */
export function useDraftHold(hasDraft: boolean): void {
  const report = useContext(DraftHoldContext);
  const id = useId();
  useEffect(() => {
    if (!hasDraft || report === null) return;
    report(id, true);
    return () => report(id, false);
  }, [hasDraft, report, id]);
}

/** useDraftHold を、書きかけを持つ部品が入れ物も描くときに、その中に置く形で使う */
export function DraftHold({ active }: { active: boolean }) {
  useDraftHold(active);
  return null;
}

/** 開閉（useFold・useSectionFold の返す形のうち、ここで使うもの） */
interface Fold {
  open: boolean;
  set: (open: boolean) => void;
}

/**
 * 中に書きかけがある間、初めの値が変わっただけでは閉じない開閉（状態が進んだ・新しい回が始まったとき）。自分で押せば閉じる。
 * 開いたままにするのは、書いているこの部品の中だけで覚える（書きかけもこのウィンドウにしかないため、保存しない）。
 * 書きかけは外側の入れ物にも伝える（入れ子のどれが閉じても中身が外れるため）。中身は DraftHoldArea で囲み、hold を渡す
 */
export function useHeldFold(fold: Fold) {
  const outer = useContext(DraftHoldContext);
  const [drafts, setDrafts] = useState<readonly string[]>([]);
  const [seen, setSeen] = useState(fold.open);
  const [kept, setKept] = useState(false);
  // 開閉が外から変わったときだけ決める（自分で押したときは set が seen を先にそろえるので、ここを通らない）
  if (seen !== fold.open) {
    setSeen(fold.open);
    setKept(keepsOpen(fold.open, drafts.length > 0));
  }
  const hold = useCallback<ReportDraft>(
    (id, has) => {
      setDrafts((ids) => (has ? [...ids.filter((x) => x !== id), id] : ids.filter((x) => x !== id)));
      outer?.(id, has);
    },
    [outer],
  );
  const open = fold.open || kept;
  const set = (next: boolean) => {
    setSeen(next);
    setKept(false);
    fold.set(next);
  };
  return { open, set, toggle: () => set(!open), hold };
}

export type HeldFold = ReturnType<typeof useHeldFold>;

/** 書きかけを受け取る入れ物の中身 */
export function DraftHoldArea({ hold, children }: { hold: ReportDraft; children: ReactNode }) {
  return <DraftHoldContext value={hold}>{children}</DraftHoldContext>;
}
