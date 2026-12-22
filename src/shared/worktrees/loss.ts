// ワークツリーを消すと失うもの（消す前の注意・片付けの確かめ・控えに入れるかの判断で同じ数え方を使う）

/** 数えた数。数えられなかったときを、0 件と取り違えない */
export type Counted = { ok: true; count: number } | { ok: false; reason: string };

export interface WorktreeLoss {
  /** 調べたときの先のコミット（ブランチの先。外れていればいまのコミット。分からなければ null） */
  tip: string | null;
  /** ブランチから外れているか（リベースの途中・コミットを直接取り出したとき） */
  detached: boolean;
  /** コミットしていない変更のファイル数（フォルダがなければ 0） */
  changes: Counted;
  /** どのリモートにもないコミット（リモートがなければ 0） */
  unpushed: Counted;
  /** 消すとどこからもたどれなくなるコミット（このワークツリーのブランチと、一緒に消すブランチは除いて数える） */
  only_here: Counted;
  /** リポジトリにリモートがあるか（なければプッシュの話はしない） */
  has_remote: boolean;
  /** 一度でもプッシュしたか */
  pushed: boolean;
}

/** 数えられなければ 0 とみなす（おおよその数でよい所だけ。消してよいかの判断には使わない） */
export const countOrZero = (counted: Counted): number => (counted.ok ? counted.count : 0);

/** コミットも失いうる消し方か（ブランチも消すか、残すブランチがない） */
export const losesCommits = (loss: Pick<WorktreeLoss, "detached">, deleteBranch: boolean): boolean => deleteBranch || loss.detached;

/** その消し方で失うものを数えられなかった理由（数えられていれば null。数えられないまま消さないために使う） */
export function lossUnknown(loss: WorktreeLoss, deleteBranch: boolean): string | null {
  const failed = [loss.changes, ...(losesCommits(loss, deleteBranch) ? [loss.only_here] : [])].find((c) => !c.ok);
  return failed && !failed.ok ? failed.reason : null;
}

const more = (seen: Counted, now: Counted): boolean => now.ok && (!seen.ok || now.count > seen.count);

/**
 * 画面に見せたとき（seen）より、いま消すと失うもの（now）が増えたか。数が同じでも、失うコミットの先が変わっていれば別のものを失うので、増えたとみなす。
 * 数えられないものは、ここではなく lossUnknown で断る
 */
export function lossGrew(seen: WorktreeLoss, now: WorktreeLoss, deleteBranch: boolean): boolean {
  if (seen.detached !== now.detached || more(seen.changes, now.changes)) return true;
  if (!losesCommits(now, deleteBranch)) return false;
  return more(seen.only_here, now.only_here) || more(seen.unpushed, now.unpushed) || (seen.tip !== now.tip && countOrZero(now.only_here) > 0);
}
