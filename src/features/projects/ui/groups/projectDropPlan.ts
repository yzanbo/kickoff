// プロジェクトをドラッグで落としたときの行き先（純粋）。サイドバーの縦並び・スライドの丸・全プロジェクトのボードのレーンで同じ決まり
import { projectRank, type ProjectSection } from "@shared/projects/groups";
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
 * moving を over に落としたときの行き先（落としても変わらなければ null）。sections は隠れたもの（絞り込み・検索・要対応）も含む並びの順で、
 * isShown はそのうち画面に出ているか（線は出ているものにだけ付けられる）。
 * グループの中は順位（projectRank。固定が先）の順なので、順位の違うものの間へ落としたら、自分の順位のいちばん近い端に寄せる。
 * 変わらないかは、寄せたあとの位置と所属で決める（全体の並びが同じでも、グループの境で隣り合うものは所属だけが変わる）
 */
export function projectDropPlan(sections: readonly ProjectSection[], moving: number, over: ProjectDropOver, isShown: (id: number) => boolean): ProjectDropPlan | null {
  const from = sections.find((s) => s.projects.some((p) => p.id === moving));
  const project = from?.projects.find((p) => p.id === moving);
  if (!from || !project) return null;
  const slotId = (s: ProjectSection) => s.slot?.id ?? null;
  if (over.kind === "slot") return over.groupId === slotId(from) ? null : { kind: "into", groupId: over.groupId };

  const to = sections.find((s) => s.projects.some((p) => p.id === over.id));
  if (!to || over.id === moving) return null;
  const rest = to.projects.filter((p) => p.id !== moving);
  const wanted = rest.findIndex((p) => p.id === over.id) + (over.side === "after" ? 1 : 0);
  // 順位の同じものの間だけに入れる（外へ落としたら、いちばん近い端へ寄せる）
  const first = rest.filter((p) => projectRank(p) < projectRank(project)).length;
  const last = rest.filter((p) => projectRank(p) <= projectRank(project)).length;
  const at = Math.min(Math.max(wanted, first), last);
  if (to === from && from.projects[at]?.id === moving) return null;

  const placed = [...rest.slice(0, at), project, ...rest.slice(at)];
  const ids = sections.flatMap((s) => (s === to ? placed : s.projects.filter((p) => p.id !== moving)).map((p) => p.id));
  return { kind: "place", groupId: slotId(to), ids, line: lineOf(rest, at, wanted, over, isShown) };
}

/**
 * 線を出す所。寄せたとき（at が wanted と違う）は、寄せた先から乗っている所へ向かって初めに見えているものに付ける
 * （寄せた先は必ず乗っている所より手前にあるので、見つからなくても乗っている所には付けられる）
 */
function lineOf(rest: readonly { id: number }[], at: number, wanted: number, over: { id: number; side: DropSide }, isShown: (id: number) => boolean): { id: number; side: DropSide } {
  if (at === wanted) return { id: over.id, side: over.side };
  const toward = at < wanted ? rest.slice(at) : rest.slice(0, at).reverse();
  return { id: toward.find((p) => isShown(p.id))?.id ?? over.id, side: at < wanted ? "before" : "after" };
}
