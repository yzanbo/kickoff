// 強制プッシュ（履歴のボタンの行・ブランチの右クリック・メッセージを書き直すダイアログ）の計算: 出すか・反映する先の言い方・確かめの文
import type { GitLostCommits, GitRefs } from "@shared/git/types";
import { commitListText } from "./commitSelectionModel";

/** 手元とリモートが分かれたか（手元にもリモートにも相手にないコミットがある）。分かれたときだけ「強制プッシュ…」を出す */
export function isDiverged(branch: { upstream: string | null; ahead: number; behind: number } | undefined): boolean {
  return Boolean(branch?.upstream) && (branch?.ahead ?? 0) > 0 && (branch?.behind ?? 0) > 0;
}

/** メッセージを書き直すダイアログの「反映する」のチェックの文（連携先が GitHub なら「GitHub」、ほかはプッシュの項目と同じくリモートの名前を「」で） */
export function reflectLabel(upstream: string, refs: GitRefs | undefined): string {
  const remote = refs?.remotes.filter((r) => upstream.startsWith(`${r.name}/`)).sort((a, b) => b.name.length - a.name.length)[0];
  const where = remote?.github ? "GitHub " : `「${remote?.name ?? upstream.slice(0, upstream.indexOf("/"))}」`;
  return `${where}にも反映する（強制プッシュ）`;
}

/** リモートから消えるコミットの文（数と、新しい方から並べた件名。並べきれない分は数で） */
export function lostText(preview: GitLostCommits): string {
  if (preview.lost === 0) return "リモートから消えるコミットはありません。";
  return `リモートから消える（どのリモートのブランチからもたどれなくなる）コミット: ${preview.lost} 件\n${commitListText(preview.lost_commits, preview.lost)}`;
}

/** リースの説明（確かめのダイアログに添える） */
export const LEASE_NOTE = "確かめたあとでほかの人がプッシュしていたら、上書きせずに取りやめます。";

/** 強制プッシュの確かめの本文 */
export function forcePushMessage(branch: string, upstream: string, preview: GitLostCommits): string {
  return [`「${upstream}」を、手元の「${branch}」で上書きします（git push --force-with-lease）。`, lostText(preview), LEASE_NOTE].join("\n\n");
}
