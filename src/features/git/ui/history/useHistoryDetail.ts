import { useState } from "react";
import type { CompareTarget } from "./commitDetailModel";

/**
 * 履歴の下の詳細の見方（比べる表示）。右クリックのメニューが切り替え、HistoryMain が描く。
 * 別のプロジェクトに切り替えたら外す（コミットはほかのリポジトリにはない）
 */
export function useHistoryDetail(projectId: number) {
  const [compared, setCompared] = useState<{ projectId: number; target: CompareTarget } | null>(null);
  const compare = compared?.projectId === projectId ? compared.target : null;
  return {
    /** 比べている両端（比べていなければ null） */
    compare,
    /** 比べる表示にする（to が null ならいまの作業場所と） */
    compareWith: (target: CompareTarget) => setCompared({ projectId, target }),
    /** 比べる表示を閉じて、選んだコミットの詳細に戻る */
    closeCompare: () => setCompared(null),
  };
}

export type HistoryDetail = ReturnType<typeof useHistoryDetail>;
