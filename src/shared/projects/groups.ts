// プロジェクトのグループ（プロジェクトを自分でまとめる。チャットのグループ ChatGroup とは別のもの）と、その並び

/** プロジェクトのグループ（プロジェクトは 1 つのグループにだけ入る。所属は Project の group_id） */
export interface ProjectGroup {
  id: number;
  name: string;
  /** 並び順（小さいほど上。No Project Group の位置 ungrouped_position と同じ番号の並び） */
  position: number;
  created_at: string;
}

/** グループの一覧と No Project Group の位置。別々に届くと途中の並びが見えるので、いつもこの組で読み、書き、知らせる */
export interface ProjectGroupLayout {
  groups: ProjectGroup[];
  /** グループに入れていないプロジェクトの見出しの位置（null ならいつも最後） */
  ungrouped_position: number | null;
}

/** プロジェクトのグループの名前の長さの上限（文字） */
export const PROJECT_GROUP_NAME_MAX = 60;

/** 見出し 1 つの場所（null は No Project Group） */
type GroupSlot = ProjectGroup | null;

/** 見出しの順（No Project Group も 1 つの場所として並べる。グループが 1 つもなければ No Project Group だけ） */
function groupSlots(layout: ProjectGroupLayout): GroupSlot[] {
  const at = (slot: GroupSlot) => (slot ? slot.position : (layout.ungrouped_position ?? Number.POSITIVE_INFINITY));
  return [...layout.groups, null].sort((a, b) => at(a) - at(b) || (a?.id ?? 0) - (b?.id ?? 0));
}

/**
 * 見出しを order の順（ID。null は No Project Group）に並べ直す。1 から番号を振り、No Project Group が最後なら「いつも最後」にする。
 * 知らない ID は捨て、書いていないグループ（並べている間に別の所で作られたもの）は後ろに続ける（No Project Group が最後ならその手前）。
 * No Project Group がちょうど 1 つ入っていない順は、位置が決まらないので null を返す
 */
export function applySlotOrder(layout: ProjectGroupLayout, order: readonly (number | null)[]): ProjectGroupLayout | null {
  if (order.filter((id) => id === null).length !== 1) return null;
  const byId = new Map(layout.groups.map((g) => [g.id, g]));
  const sent = [...new Set(order)].filter((id) => id === null || byId.has(id));
  const missing = groupSlots(layout).flatMap((slot) => (slot && !sent.includes(slot.id) ? [slot.id] : []));
  const ungroupedLast = sent.at(-1) === null;
  const ids = ungroupedLast ? [...sent.slice(0, -1), ...missing, null] : [...sent, ...missing];
  return {
    groups: ids.flatMap((id, i) => (id === null ? [] : [{ ...byId.get(id)!, position: i + 1 }])),
    ungrouped_position: ungroupedLast ? null : ids.indexOf(null) + 1,
  };
}
