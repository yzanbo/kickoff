// 画面に覚えていたタグの並び順と絞り込みを、プロジェクトのグループへ引き継ぐときの読み方（使うのは projects の画面の legacyTags.ts だけ）

/** 覚えていた絞り込みで「タグのないプロジェクト」を表す値 */
export const UNTAGGED = "";

/** 並べた順（order）でタグを並べる。order にないタグは後ろに名前順のまま */
export function orderTags(tags: readonly string[], order: readonly string[]): string[] {
  const rank = new Map(order.map((t, i) => [t, i]));
  const placed = tags.filter((t) => rank.has(t)).sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  return [...placed, ...tags.filter((t) => !rank.has(t))];
}
