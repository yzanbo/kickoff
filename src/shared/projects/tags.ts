// プロジェクトのタグ（仕事・プライベート・クライアント A など）。コアと画面で共有する（Node 依存なし）

/** 1 つのタグの長さの上限（文字） */
export const MAX_TAG_LENGTH = 30;

/** 1 つのプロジェクトに付けられるタグの数の上限 */
export const MAX_TAGS = 20;

/** タグの絞り込みで「タグのないプロジェクト」を表す値（タグは空にならないので、ほかのタグと重ならない） */
export const UNTAGGED = "";

/** 前後の空白を除き、空のものと重複を除く（順は最初に出てきた順のまま） */
export function normalizeTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim();
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/** 並べた順（order）でタグを並べる。order にないタグは後ろに名前順のまま */
export function orderTags(tags: readonly string[], order: readonly string[]): string[] {
  const rank = new Map(order.map((t, i) => [t, i]));
  const placed = tags.filter((t) => rank.has(t)).sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  return [...placed, ...tags.filter((t) => !rank.has(t))];
}
