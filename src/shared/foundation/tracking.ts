// 手元のブランチの追いかけ先（プッシュ・プルの相手として Git に記録されたリモートのブランチ）。読むのは土台の trackingOf（コア）だけ

export interface Tracking {
  /** リモートの名前（origin など） */
  remote: string;
  /** リモートの中のブランチの名前 */
  branch: string;
  /** 設定は残っているが、リモートから消えて手元の記録（refs/remotes/…）もない */
  gone: boolean;
}

/**
 * 同じ名前のブランチを公開するリモート（追いかけ先がない・名前がずれているときの送り先。GitHub 側の相手を決めるときも同じ）。
 * origin があれば origin、なければ 1 つだけのリモート。2 つ以上で origin がなければ、どれへ送るか決められないので null
 */
export const publishRemoteOf = (remotes: readonly string[]): string | null => (remotes.includes("origin") ? "origin" : remotes.length === 1 ? remotes[0] : null);

/** 「origin/main」の形の名前 */
export const trackingName = (tracking: Pick<Tracking, "remote" | "branch">): string => `${tracking.remote}/${tracking.branch}`;
