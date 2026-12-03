// 強制プッシュ（帯・ブランチの右クリック・メッセージを書き直す窓）の計算: 出すか・反映する先の言い方・確かめの文
import type { GitForcePushPreview, GitRefs } from "@shared/git/types";
import { shortHash } from "./commitMenuModel";

/** 手元とリモートが分かれたか（手元にもリモートにも相手にないコミットがある）。分かれたときだけ「強制プッシュ…」を出す */
export function isDiverged(branch: { upstream: string | null; ahead: number; behind: number } | undefined): boolean {
  return Boolean(branch?.upstream) && (branch?.ahead ?? 0) > 0 && (branch?.behind ?? 0) > 0;
}

/** メッセージを書き直す窓の「反映する」のチェックの文（連携先が GitHub なら「GitHub」、ほかはプッシュの項目と同じくリモートの名前を「」で） */
export function reflectLabel(upstream: string, refs: GitRefs | undefined): string {
  const remote = refs?.remotes.filter((r) => upstream.startsWith(`${r.name}/`)).sort((a, b) => b.name.length - a.name.length)[0];
  const where = remote?.github ? "GitHub " : `「${remote?.name ?? upstream.slice(0, upstream.indexOf("/"))}」`;
  return `${where}にも反映する（強制プッシュ）`;
}

/** 消えるコミットを 1 行ずつ（新しい方から並べた短い番号と件名。並べきれない分は数で。強制プッシュ・リセットの確かめで共通） */
export function lostLines(preview: Pick<GitForcePushPreview, "lost" | "lost_commits">): string {
  const lines = preview.lost_commits.map((c) => `・${shortHash(c.hash)} ${c.subject}`);
  if (preview.lost > preview.lost_commits.length) lines.push(`ほか ${preview.lost - preview.lost_commits.length} 件`);
  return lines.join("\n");
}

/** リモートから消えるコミットの文（数と、新しい方から並べた件名。並べきれない分は数で） */
export function lostText(preview: Pick<GitForcePushPreview, "lost" | "lost_commits">): string {
  if (preview.lost === 0) return "リモートから消えるコミットはありません。";
  return `リモートから消える（どのリモートのブランチからもたどれなくなる）コミット: ${preview.lost} 件\n${lostLines(preview)}`;
}

/** リースの説明（確かめの窓に添える） */
export const LEASE_NOTE = "確かめたあとでほかの人がプッシュしていたら、上書きせずに取りやめます。";

/** 強制プッシュの確かめの本文 */
export function forcePushMessage(branch: string, upstream: string, preview: Pick<GitForcePushPreview, "lost" | "lost_commits">): string {
  return [`「${upstream}」を、手元の「${branch}」で上書きします（git push --force-with-lease）。`, lostText(preview), LEASE_NOTE].join("\n\n");
}
