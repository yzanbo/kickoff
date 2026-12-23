// プロジェクトをドラッグで落としたときの行き先（純粋）。サイドバーの縦並び・スライドの丸で同じ決まり
import type { ProjectSection } from "@shared/projects/groups";
import type { DropSide } from "@/foundation/ui/lib/moveInList";

/** 乗っている所: プロジェクトの前後か、グループの見出し（null は No Project Group） */
export type ProjectDropOver = { kind: "project"; id: number; side: DropSide } | { kind: "slot"; groupId: number | null };

/** 落としたときにすること */
export type ProjectDropPlan =
  /** 所属だけを変える（並び順の設定は変えない） */
  | { kind: "into"; groupId: number | null }
  /** 所属と並びを変える（ids は隠れたものも含む全体の並び。line は実際に入る所で、線をそこに出す） */
  | { kind: "place"; groupId: number | null; ids: number[]; line: { id: number; side: DropSide } };

/**
 * moving を over に落としたときの行き先（落としても変わらなければ null）。sections は絞り込みで隠れたものも含む、いま見えている順。
 * 固定したものはグループの先頭側、していないものはその後ろに並ぶので、境をまたいで落としたら自分の側のいちばん近い端に寄せる。
 * 変わらないかは、寄せたあとの位置と所属で決める（全体の並びが同じでも、グループの境で隣り合うものは所属だけが変わる）
 */
export function projectDropPlan(sections: readonly ProjectSection[], moving: number, over: ProjectDropOver): ProjectDropPlan | null {
  const from = sections.find((s) => s.projects.some((p) => p.id === moving));
  const project = from?.projects.find((p) => p.id === moving);
  if (!from || !project) return null;
  const slotId = (s: ProjectSection) => s.slot?.id ?? null;
  if (over.kind === "slot") return over.groupId === slotId(from) ? null : { kind: "into", groupId: over.groupId };

  const to = sections.find((s) => s.projects.some((p) => p.id === over.id));
  if (!to || over.id === moving) return null;
  const rest = to.projects.filter((p) => p.id !== moving);
  const wanted = rest.findIndex((p) => p.id === over.id) + (over.side === "after" ? 1 : 0);
  const pinned = rest.filter((p) => p.pinned).length;
  const at = project.pinned ? Math.min(wanted, pinned) : Math.max(wanted, pinned);
  if (to === from && from.projects[at]?.id === moving) return null;

  const placed = [...rest.slice(0, at), project, ...rest.slice(at)];
  const ids = sections.flatMap((s) => (s === to ? placed : s.projects.filter((p) => p.id !== moving)).map((p) => p.id));
  // 寄せたときの線は、乗っている所に近いほうの隣に出す（寄せた先は必ず乗っている所との間にあるので、その隣はいつもある）
  const line: { id: number; side: DropSide } = at === wanted ? { id: over.id, side: over.side } : at < wanted ? { id: rest[at].id, side: "before" } : { id: rest[at - 1].id, side: "after" };
  return { kind: "place", groupId: slotId(to), ids, line };
}
