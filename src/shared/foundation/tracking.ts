// 手元のブランチの追いかけ先（プッシュ・プルの相手として Git に記録されたリモートのブランチ）。読むのは土台の trackingOf（コア）だけ

export interface Tracking {
  /** リモートの名前（origin など） */
  remote: string;
  /** リモートの中のブランチの名前 */
  branch: string;
  /** 設定は残っているが、リモートから消えて手元の記録（refs/remotes/…）もない */
  gone: boolean;
}

/** 「origin/main」の形の名前 */
export const trackingName = (tracking: Pick<Tracking, "remote" | "branch">): string => `${tracking.remote}/${tracking.branch}`;
