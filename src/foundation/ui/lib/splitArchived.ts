/** 未アーカイブとアーカイブ済みに分ける（並びはそのまま） */
export function splitArchived<T extends { archived_at: string | null }>(list: readonly T[]): [T[], T[]] {
  return [list.filter((item) => !item.archived_at), list.filter((item) => item.archived_at)];
}
