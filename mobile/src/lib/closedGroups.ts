// 一覧で閉じたプロジェクトのグループの覚え（純粋。本体ごとに、閉じたものの ID だけを持つ。null は No Project Group）
import type { ProjectGroupLayout } from "@shared/projects/groups";

export type ClosedGroups = readonly (number | null)[];

/** 保管庫から読んだ覚え（読めない・形の合わないものは空 = すべて開く） */
export function parseClosedGroups(raw: string | null): ClosedGroups {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((id): id is number | null => id === null || Number.isInteger(id)) : [];
  } catch {
    return [];
  }
}

/** 開閉を逆にする。もうないグループの ID はここで落とす（消したグループの覚えを残さない） */
export function toggleClosedGroup(closed: ClosedGroups, id: number | null, layout: ProjectGroupLayout): ClosedGroups {
  const next = closed.includes(id) ? closed.filter((x) => x !== id) : [...closed, id];
  return next.filter((x) => x === null || layout.groups.some((g) => g.id === x));
}

/** 保管庫を読み終える前に開閉したとき（touched）の合わせ方: 開閉したものは画面のとおり（shown）、ほかは読んだ覚え（stored）のまま */
export const mergeClosedGroups = (stored: ClosedGroups, shown: ClosedGroups, touched: ClosedGroups): ClosedGroups => [
  ...stored.filter((id) => !touched.includes(id)),
  ...shown.filter((id) => touched.includes(id)),
];
