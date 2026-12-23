// サイドバーのプロジェクトの見出しと中身の木（純粋）。描く部品（ProjectList・WorkspaceDots）と、キーで行を移る並び（サイドバーの枠の pageIds）が
// 同じ木を読む（別々に作ると、閉じたグループの中の行へキーで移ってしまう）
import { groupOf, slotLabel, splitByGroup, type GroupSlot, type ProjectGroupLayout } from "@shared/projects/groups";
import type { GroupFilterId } from "@/features/projects/ui";
import { isActiveUserProject, isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { foldRule, type FoldRule } from "@/foundation/ui/hooks/foldRule";

/** 見出し: グループ（slot が null なら No Project Group）か、グループが 1 つもないときの「固定」と「プロジェクト」 */
export type SectionHead = { kind: "group"; slot: GroupSlot } | { kind: "pinned" } | { kind: "rest" };

/** 見出し 1 つと中のプロジェクト（head が null なら見出しを出さない） */
export interface NavSection {
  head: SectionHead | null;
  projects: Project[];
}

/** 出す見出しを絞る条件 */
interface SectionFilter {
  /** 中身のないグループの見出しを出さない（検索の間） */
  hideEmpty: boolean;
  /** 絞り込みで選んだグループ（null は No Project Group。選んでいないグループの見出しは出さない。空なら絞らない） */
  selected: readonly GroupFilterId[];
}

/** 上から描く順（共通 → 見出しごと → アーカイブしたもの） */
export interface NavSections {
  common: Project[];
  sections: NavSection[];
  archived: Project[];
}

/**
 * 出している並び ordered を見出しごとに分ける（順は変えない）。中身のないグループの見出しを出すかは filter で決める。
 * グループが 1 つもなければ、固定したものがあるときだけ「固定」と「プロジェクト」に分ける
 */
export function navSections(ordered: readonly Project[], isArchived: (id: number) => boolean, layout: ProjectGroupLayout, filter: SectionFilter): NavSections {
  const shown = ordered.filter((p) => !isCommonProject(p) && !isArchived(p.id));
  return {
    common: ordered.filter(isCommonProject),
    sections: layout.groups.length > 0 ? groupSections(shown, layout, filter) : pinSections(shown),
    archived: ordered.filter((p) => isArchived(p.id)),
  };
}

const groupSections = (shown: readonly Project[], layout: ProjectGroupLayout, { hideEmpty, selected }: SectionFilter): NavSection[] =>
  splitByGroup(shown, layout)
    .filter((s) => s.projects.length > 0 || (!hideEmpty && (selected.length === 0 || selected.includes(s.slot?.id ?? null))))
    .map(({ slot, projects }) => ({ head: { kind: "group", slot }, projects }));

function pinSections(shown: Project[]): NavSection[] {
  const pinned = shown.filter((p) => p.pinned);
  if (pinned.length === 0) return [{ head: null, projects: shown }];
  const all: NavSection[] = [
    { head: { kind: "pinned" }, projects: pinned },
    { head: { kind: "rest" }, projects: shown.filter((p) => !p.pinned) },
  ];
  return all.filter((s) => s.projects.length > 0);
}

/** グループの開閉を覚える場所（プロジェクトから下の "sidebar" と分ける。「すべて閉じる / 開く」はグループを変えない） */
export const GROUP_FOLD_PLACE = "sidebarGroups";

/** グループの見出しの開閉のキー（場所 GROUP_FOLD_PLACE の中） */
export const groupFoldKey = (slot: GroupSlot): string => (slot ? `g${slot.id}` : "none");

/**
 * 開いたプロジェクトを見せるために開くグループの、開閉のキー（開かないなら null）。スライドには見出しがなく、移るたびに開くと縦並びに戻したときに
 * 全部開いているので、縦並び（stack）のときだけ。グループの一覧が届く前（loaded が false）は所属が分からないので開かない
 */
export function groupToOpen(project: Project | undefined, { stack, loaded, layout }: { stack: boolean; loaded: boolean; layout: ProjectGroupLayout }): string | null {
  if (!project || !stack || !loaded || layout.groups.length === 0 || !isActiveUserProject(project)) return null;
  return groupFoldKey(groupOf(project, layout));
}

/** 見出しを見分けるキー（グループは開閉のキーと同じ） */
export const sectionKey = (head: SectionHead | null): string => (head === null ? "all" : head.kind === "group" ? groupFoldKey(head.slot) : head.kind);

/** 見出しの開閉の決まり（初めは開く。グループでない見出しは閉じられない） */
export const sectionFold = (head: SectionHead | null): FoldRule => (head?.kind === "group" ? foldRule(groupFoldKey(head.slot), true) : { kind: "always" });

/** 縦並びで見えているプロジェクトの ID（閉じたグループの中を除く。上から描く順） */
export const openPageIds = (nav: NavSections, isOpen: (section: NavSection) => boolean): number[] =>
  [...nav.common, ...nav.sections.filter(isOpen).flatMap((s) => s.projects), ...nav.archived].map((p) => p.id);

/**
 * スライドの丸の列で、手前に区切りの線を引く丸（プロジェクトの ID → 線に指を置くと出す、線の後ろのまとまりの名前。null は名前なし）。
 * グループがあればグループの境だけ、なければ固定したものの後ろだけに引く（列の先頭には引かない）
 */
export function dotBreaks({ common, sections, archived }: NavSections): ReadonlyMap<number, string | null> {
  const breaks = new Map<number, string | null>();
  const parts: { first: Project | undefined; name: string | null; line: boolean }[] = [
    ...sections.map((s, i) => ({ first: s.projects.at(0), name: s.head?.kind === "group" ? slotLabel(s.head.slot) : null, line: s.head?.kind === "group" || sections[i - 1]?.head?.kind === "pinned" })),
    { first: archived.at(0), name: "アーカイブしたプロジェクト", line: sections.at(-1)?.head?.kind === "group" },
  ];
  let before = common.length > 0;
  for (const { first, name, line } of parts) {
    if (!first) continue;
    if (line && before) breaks.set(first.id, name);
    before = true;
  }
  return breaks;
}
