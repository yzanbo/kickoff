// 手元のブランチの追いかけ先（プッシュ・プルの相手として Git に記録されたリモートのブランチ）。読むのは土台の trackingOf（コア）だけ

export interface Tracking {
  /** リモートの名前（origin など） */
  remote: string;
  /** リモートの中のブランチの名前 */
  branch: string;
  /** 設定はあるが、手元の記録（refs/remotes/…）がない（リモートから消えた・取ってくる範囲の外） */
  gone: boolean;
}

/**
 * リモートの一覧にない場所を追いかけている印（gh pr checkout で取り出したほかの人の PR は、fork の URL か、連携先の refs/pull/…/head を追いかける）。
 * 公開するリモートに同じ名前のブランチがあっても、このブランチのものではない
 */
export const OUTSIDE = "outside";

/** ブランチが追いかけているもの（なければ null） */
export type BranchTracking = Tracking | typeof OUTSIDE | null;

/**
 * 同じ名前のブランチを公開するリモート（追いかけ先がない・名前がずれているときの送り先。GitHub 側の相手を決めるときも同じ）。
 * origin があれば origin、なければ 1 つだけのリモート。2 つ以上で origin がなければ、どれへ送るか決められないので null
 */
export const publishRemoteOf = (remotes: readonly string[]): string | null => (remotes.includes("origin") ? "origin" : remotes.length === 1 ? remotes[0] : null);

/**
 * 手元のブランチと同じ名前のブランチを置くリモート（PR はそこから出す）。同じ名前を追いかけていればそのリモート（リモートから消えたあとも、出した PR を探すのに使う）、
 * 追いかけていない・名前がずれていれば公開するリモート。決められなければ null
 */
export function headRemoteOf(branch: string, tracking: BranchTracking, remotes: readonly string[]): string | null {
  if (tracking === OUTSIDE) return null;
  return tracking?.branch === branch ? tracking.remote : publishRemoteOf(remotes);
}

/** 「origin/main」の形の名前のリモート（リモートの名前にも「/」が入ることがあるので、一覧の長いものから当てる）。どれにも当たらなければ null */
export const remoteOfRef = (name: string, remotes: readonly string[]): string | null => remotes.filter((r) => name.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0] ?? null;

/** 画面で見せるリモートの名前（リモートを消したあとに残った記録は一覧に当たらないので、「/」の前。「/」がなければそのまま） */
export const shownRemoteOf = (name: string, remotes: readonly string[]): string => remoteOfRef(name, remotes) ?? name.split("/")[0];

/** 「origin/main」の形の名前 */
export const trackingName = (tracking: Pick<Tracking, "remote" | "branch">): string => `${tracking.remote}/${tracking.branch}`;
