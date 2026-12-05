// ファイルを戻す前の一覧（FileRestoreDialog）の状態と操作: ほかから変わったファイルの選択（初めはどれも選ばない = 利用者の変更を黙って消さない）と、決めたときに渡すもの
import { useState } from "react";
import type { FileRestorePlan } from "@shared/chat/fileRestore";
import { canRestore, chosenElsewhere, type FileRestoreChoice } from "./fileRestoreModel";

export function useFileRestoreChoice(plan: FileRestorePlan) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (path: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(path);
      else next.delete(path);
      return next;
    });
  return {
    selected,
    toggle,
    restorable: canRestore(plan, selected),
    /** 決めたときに返すもの（restoreFiles でなければ、選んだものも渡さない） */
    choice: (restoreFiles: boolean): FileRestoreChoice => ({ restoreFiles, changedElsewhere: restoreFiles ? chosenElsewhere(plan, selected) : [] }),
  };
}
