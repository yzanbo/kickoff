import { useState } from "react";
import type { CompareTarget, CommitDetailView } from "./commitDetailModel";
import type { CommitFileTarget } from "./CommitFileMenu";

/** 詳細で出してほしいファイル（右クリックの近道。そのコミットの詳細を出している間だけ効く。新しく作るたびに「変更」のタブでそのファイルを選び直す） */
export interface FileFocus {
  hash: string;
  path: string;
}

/**
 * 履歴の下の詳細の見方（比べる表示・右側の「差分｜ファイル全体」・出してほしいファイル）。右クリックのメニューが切り替え、HistoryMain が描く。
 * 「ファイル全体」はコミット・ファイルを選び直しても続ける。比べる表示は別のプロジェクトに切り替えたら外す（コミットはほかのリポジトリにはない）
 */
export function useHistoryDetail(projectId: number) {
  const [compared, setCompared] = useState<{ projectId: number; target: CompareTarget } | null>(null);
  const compare = compared?.projectId === projectId ? compared.target : null;
  const [view, setView] = useState<CommitDetailView>("diff");
  const [focus, setFocus] = useState<FileFocus | null>(null);
  return {
    /** 比べている両端（比べていなければ null） */
    compare,
    /** 比べる表示にする（to が null ならいまの作業場所と） */
    compareWith: (target: CompareTarget) => setCompared({ projectId, target }),
    /** 比べる表示を閉じて、選んだコミットの詳細に戻る */
    closeCompare: () => setCompared(null),
    view,
    setView,
    focus,
    /** ファイルの右クリックの「このコミットのときの中身を見る」（そのファイルを選んで「ファイル全体」にする） */
    showContent: ({ commit, file }: CommitFileTarget) => {
      setCompared(null);
      setView("file");
      setFocus({ hash: commit.hash, path: file.path });
    },
  };
}

export type HistoryDetail = ReturnType<typeof useHistoryDetail>;
