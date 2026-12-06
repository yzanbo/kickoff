// プロジェクトの一覧（ProjectList）の並びの計算（純粋）

/**
 * 縦並びで「アーカイブしたプロジェクト」の見出しを置く位置（ordered の何番目の前か）。絞り込み（検索・タグ）を通した並びの中の、最初のしまったプロジェクトの前。
 * しまったものが並びにない（出していない・絞り込みで外れた）ときは最後（ordered.length。押して開閉できるよう見出しは残す）
 */
export function archivedHeadAt(ordered: readonly { id: number }[], isArchived: (id: number) => boolean): number {
  const at = ordered.findIndex((p) => isArchived(p.id));
  return at < 0 ? ordered.length : at;
}
