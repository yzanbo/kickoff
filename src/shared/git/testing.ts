// Git（ワークツリーの PR の知らせなど）のテストのデータ（テストからだけ使う）
import type { WorktreePrNotice } from "./types";

/** ワークツリーの PR の知らせ（プロジェクト 1・ブランチ「b<番号>」・マージ済み・確認を閉じていない・片付け中でない） */
export function makeWorktreePrNotice(number: number, patch: Partial<WorktreePrNotice> = {}): WorktreePrNotice {
  return {
    project_id: 1,
    worktree: `/w/b${number}`,
    branch: `b${number}`,
    pr: { number, title: `PR ${number}`, url: `https://github.com/o/r/pull/${number}`, state: "MERGED" },
    dismissed: false,
    cleaning: false,
    ...patch,
  };
}
