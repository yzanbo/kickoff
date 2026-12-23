import { useState } from "react";
import { keptDefaultOf } from "./sectionFoldModel";

/** 欄と回の初めの値（同じ状態のあいだは、一度開いたら閉じる側へは変えない。at = いまの状態になった時刻） */
export function useKeptDefault(at: string, open: boolean): boolean {
  const [kept, setKept] = useState({ at, open });
  const next = keptDefaultOf(kept, at, open);
  if (next !== kept) setKept(next);
  return next.open;
}
