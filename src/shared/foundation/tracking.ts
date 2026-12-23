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

/**
 * 手元のブランチと同じ名前のブランチを置くリモート（PR はそこから出す）。同じ名前を追いかけていればそのリモート（リモートから消えたあとも、出した PR を探すのに使う）、
 * 追いかけていない・名前がずれていれば公開するリモート。決められなければ null
 */
export const headRemoteOf = (branch: string, tracking: Tracking | null, remotes: readonly string[]): string | null => (tracking?.branch === branch ? tracking.remote : publishRemoteOf(remotes));

/** 「origin/main」の形の名前のリモート（リモートの名前にも「/」が入ることがあるので、一覧の長いものから当てる）。どれにも当たらなければ null */
export const remoteOfRef = (name: string, remotes: readonly string[]): string | null => remotes.filter((r) => name.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0] ?? null;

/** 画面で見せるリモートの名前（リモートを消したあとに残った記録は一覧に当たらないので、「/」の前。「/」がなければそのまま） */
export const shownRemoteOf = (name: string, remotes: readonly string[]): string => remoteOfRef(name, remotes) ?? name.split("/")[0];

/** 「origin/main」の形の名前 */
export const trackingName = (tracking: Pick<Tracking, "remote" | "branch">): string => `${tracking.remote}/${tracking.branch}`;
