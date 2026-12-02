// 全ノートの画面の計算（欄の並び・「〜へ移す」の行き先・欄の開閉の覚え方。純粋）
import { NOTE_AREA_LABELS, type NoteArea } from "@shared/notes/areas";
import type { NoteMoveTarget } from "@/features/notes/ui/tree/NoteListMenu";
import { canTransferNotes } from "@/features/notes/ui/tree/noteMoveModel";
import { projectFoldKey } from "@/features/projects/ui";

/** 全ノートの画面の欄の開閉を覚える場所（ノートのタブ・右サイドバーの "notes" とは別に覚える。欄の数も初めの開き方も違うため） */
export const ALL_NOTES_FOLD_PLACE = "allNotes";

/** 全ノートの画面の欄 1 つ */
export interface AllNotesSection {
  projectId: number;
  area: NoteArea;
  /** 見出しの名前（共通のノートは「共通のノート」、プロジェクトはその名前。AI に見せないノートは「持ち主の名前（AI に見せないノート）」） */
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
 * それぞれのふつうのノートの欄のすぐ上に AI に見せないノートの欄を置く
 */
export function allNotesSections(common: { projectId: number; title: string } | null, projects: readonly { id: number; name: string }[], hidden: boolean): AllNotesSection[] {
  const owners = [...(common ? [{ id: common.projectId, name: common.title, common: true }] : []), ...projects.map((p) => ({ ...p, common: false }))];
  return owners.flatMap((o) => {
    const notes: AllNotesSection = { projectId: o.id, area: "notes", title: o.name, common: o.common, foldKey: allNotesFoldKey(o.id, o.common, "notes"), defaultOpen: o.common };
    if (!hidden) return [notes];
    // 欄の幅が狭く名前の後ろが切れるので、持ち主の名前を先に書く（どのプロジェクトの分か見分けられるように）
    const title = `${o.name}（${NOTE_AREA_LABELS.ai_hidden}）`;
    return [{ projectId: o.id, area: "ai_hidden", title, common: o.common, foldKey: allNotesFoldKey(o.id, o.common, "ai_hidden"), defaultOpen: false }, notes];
  });
}

/** 「〜へ移す」の文 */
function moveLabel(s: AllNotesSection): string {
  if (s.area === "ai_hidden") return `${NOTE_AREA_LABELS.ai_hidden}へ移す`;
  return s.common ? "共通のノートへ移す" : `「${s.title}」のノートへ移す`;
}

/** その欄の右クリックの「〜へ移す」の行き先（動かせるほかの欄の根。多ければメニューが「ほかの欄へ移す」の横にまとめる） */
export function allNotesMoveTargets(sections: readonly AllNotesSection[], from: AllNotesSection): NoteMoveTarget[] {
  return sections
    .filter((s) => (s.projectId !== from.projectId || s.area !== from.area) && canTransferNotes(from, s))
    .map((s) => ({ projectId: s.projectId, area: s.area, name: s.title, label: moveLabel(s) }));
}
