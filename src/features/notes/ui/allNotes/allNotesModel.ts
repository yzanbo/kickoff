// 全ノートの画面の計算（欄の並び・「〜へ移す」の行き先・欄の開閉の覚え方・新しいノートを作る欄。純粋）
import { NOTE_AREA_LABELS, type NoteArea } from "@shared/notes/areas";
import type { NoteMoveTarget } from "@/features/notes/ui/tree/NoteListMenu";
import { canTransferNotes, sectionKey, type NoteSectionRef } from "@/features/notes/ui/tree/noteMoveModel";
import { projectFoldKey } from "@/features/projects/ui";

/** 全ノートの画面の欄の開閉を覚える場所（ノートのタブ・ツールパネルの "notes" とは別に覚える。欄の数も初めの開き方も違うため） */
export const ALL_NOTES_FOLD_PLACE = "allNotes";

/** 全ノートの画面の欄 1 つ */
export interface AllNotesSection {
  projectId: number;
  area: NoteArea;
  /** 見出しの名前（共通のノートは「共通のノート」、プロジェクトはその名前。AI に見せないノートは持ち主の見出しの中の行なので「AI に見せないノート」だけ） */
  title: string;
  common: boolean;
  /** 開閉の覚えのキー */
  foldKey: string;
  /** 覚えていないときに開いているか（共通のノートは開き、プロジェクトと AI に見せないノートは閉じる = 開くまで一覧を読みに行かない） */
  defaultOpen: boolean;
}

/** 欄の開閉の覚えのキー（共通のノートは 1 つ、プロジェクトはほかの「全」の画面と同じ id ごとのキー。AI に見せないノートは頭に h） */
export const allNotesFoldKey = (projectId: number, common: boolean, area: NoteArea) => `${area === "ai_hidden" ? "h" : ""}${common ? "common" : projectFoldKey(projectId)}`;

/**
 * 欄の並び: いちばん上に共通のノート（使えないとき・まだ分からないときは null で入れない）、その下にプロジェクトを渡した順で
 * （サイドバーと同じ並び。見えない・アーカイブしたプロジェクトは置く側が外して渡す）。hidden（AI に見せないノートを使える）なら、
 * それぞれのふつうのノートの欄のすぐ前に AI に見せないノートの欄を置く（画面では持ち主の見出しの中の先頭の行。持ち主ごとの組は allNotesOwners）
 */
export function allNotesSections(common: { projectId: number; title: string } | null, projects: readonly { id: number; name: string }[], hidden: boolean): AllNotesSection[] {
  const owners = [...(common ? [{ id: common.projectId, name: common.title, common: true }] : []), ...projects.map((p) => ({ ...p, common: false }))];
  return owners.flatMap((o) => {
    const notes: AllNotesSection = { projectId: o.id, area: "notes", title: o.name, common: o.common, foldKey: allNotesFoldKey(o.id, o.common, "notes"), defaultOpen: o.common };
    if (!hidden) return [notes];
    const title = NOTE_AREA_LABELS.ai_hidden;
    return [{ projectId: o.id, area: "ai_hidden", title, common: o.common, foldKey: allNotesFoldKey(o.id, o.common, "ai_hidden"), defaultOpen: false }, notes];
  });
}

/** 持ち主 1 つ（見出しになるふつうのノートの欄と、その中の先頭の行になる AI に見せないノートの欄。使えなければ null） */
export interface AllNotesOwner {
  notes: AllNotesSection;
  hidden: AllNotesSection | null;
}

/** 欄の並びを持ち主ごとにまとめる（並びは allNotesSections のまま） */
export function allNotesOwners(sections: readonly AllNotesSection[]): AllNotesOwner[] {
  return sections
    .filter((s) => s.area === "notes")
    .map((notes) => ({ notes, hidden: sections.find((s) => s.projectId === notes.projectId && s.area === "ai_hidden") ?? null }));
}

/** 「〜へ移す」の文 */
function moveLabel(s: AllNotesSection): string {
  if (s.area === "ai_hidden") return `${NOTE_AREA_LABELS.ai_hidden}へ移す`;
  return s.common ? "共通のノートへ移す" : `「${s.title}」のノートへ移す`;
}

/**
 * その欄の右クリックの「〜へ移す」の行き先（動かせるほかの欄の根。多ければメニューが「ほかの欄へ移す」の横にまとめる）。
 * hiddenUnavailable（AI に見せないノートのフォルダが重なって使えない）なら、ふつうのノートの欄に、同じ持ち主の AI に見せないノートへ移すを押せない形で添える
 * （いつもの項目が消えて戸惑わないように。理由は行の ⚠ を押すと出る）
 */
export function allNotesMoveTargets(sections: readonly AllNotesSection[], from: AllNotesSection, hiddenUnavailable = false): NoteMoveTarget[] {
  const targets: NoteMoveTarget[] = sections
    .filter((s) => (s.projectId !== from.projectId || s.area !== from.area) && canTransferNotes(from, s))
    .map((s) => ({ projectId: s.projectId, area: s.area, name: s.title, label: moveLabel(s) }));
  if (!hiddenUnavailable || from.area !== "notes") return targets;
  const label = moveLabel({ ...from, area: "ai_hidden" });
  return [...targets, { projectId: from.projectId, area: "ai_hidden", name: NOTE_AREA_LABELS.ai_hidden, label, disabled: true }];
}

/**
 * キーの「新しいノート」（notes.newNote）を作る欄のキー（sectionKey）: 選んでいる欄、なければ右で表示中のノートの欄（その欄でノートの行を選んでいるのと同じ）、
 * なければいちばん上のふつうのノートの欄（共通のノートを使えれば共通）。並んでいない欄は選ばない（ふつうのノートの欄が 1 つもなければ null）
 */
export function newNoteSectionKey(sections: readonly AllNotesSection[], active: string | null, shown: NoteSectionRef | null): string | null {
  const keys = new Set(sections.map((s) => sectionKey(s.projectId, s.area)));
  const first = sections.find((s) => s.area === "notes");
  const candidates = [active, shown && sectionKey(shown.projectId, shown.area), first && sectionKey(first.projectId, first.area)];
  return candidates.find((k): k is string => typeof k === "string" && keys.has(k)) ?? null;
}
