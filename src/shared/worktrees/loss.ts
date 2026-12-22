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
