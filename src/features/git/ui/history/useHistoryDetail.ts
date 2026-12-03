import { useState } from "react";
import type { CompareTarget, CommitDetailView } from "./commitDetailModel";
import type { CommitFileTarget } from "./CommitFileMenu";

/** 詳細で出してほしいファイル（右クリックの近道。そのコミットの詳細を出している間だけ効く。新しく作るたびに「変更」のタブでそのファイルを選び直す） */
export interface FileFocus {
  hash: string;
  path: string;
}

/**
 * 履歴の見方（表を絞るファイル・比べる表示・右側の「差分｜ファイル全体」・出してほしいファイル）。右クリックのメニューが切り替え、HistoryMain が描く。
 * 「ファイル全体」はコミット・ファイルを選び直しても続ける。絞り込みと比べる表示は別のプロジェクトに切り替えたら外す（ほかのリポジトリにはない）
 */
export function useHistoryDetail(projectId: number) {
  const [compared, setCompared] = useState<{ projectId: number; target: CompareTarget } | null>(null);
  const compare = compared?.projectId === projectId ? compared.target : null;
  const [filtered, setFiltered] = useState<{ projectId: number; path: string } | null>(null);
  const [view, setView] = useState<CommitDetailView>("diff");
  const [focus, setFocus] = useState<FileFocus | null>(null);
  /** 比べる表示を閉じて、そのコミットの詳細でそのファイルを出す（右クリックの近道・AI の open_commit） */
  const focusOn = (hash: string, path: string) => {
    setCompared(null);
    setFocus({ hash, path });
  };
  return {
    /** 表を絞っているファイル（ファイルの履歴。絞っていなければ null） */
    fileFilter: filtered?.projectId === projectId ? filtered.path : null,
    /** ファイルの右クリックの「このファイルの履歴」（表をそのファイルを変えたコミットだけにし、詳細はそのファイルを出す） */
    showHistory: ({ commit, file }: CommitFileTarget) => {
      setFiltered({ projectId, path: file.path });
      focusOn(commit.hash, file.path);
    },
    /** 絞り込みを外して、すべてのコミットに戻る */
    clearFilter: () => setFiltered(null),
    /** 比べている両端（比べていなければ null） */
    compare,
    /** 比べる表示にする（to が null ならいまの作業場所と） */
    compareWith: (target: CompareTarget) => setCompared({ projectId, target }),
    /** 比べる表示を閉じて、選んだコミットの詳細に戻る */
    closeCompare: () => setCompared(null),
    view,
    setView,
    focus,
    /** そのコミットの詳細でそのファイルの差分を出す（AI の open_commit） */
    focusFile: (hash: string, path: string) => {
      setView("diff");
      focusOn(hash, path);
    },
    /** ファイルの右クリックの「このコミットのときの中身を見る」（そのファイルを選んで「ファイル全体」にする） */
    showContent: ({ commit, file }: CommitFileTarget) => {
      setView("file");
      focusOn(commit.hash, file.path);
    },
  };
}

export type HistoryDetail = ReturnType<typeof useHistoryDetail>;
