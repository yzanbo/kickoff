import { EyeOff, FileCode2, StickyNote } from "lucide-react";
import { noteKindOf } from "@shared/notes/kinds";
import { NOTE_AREAS, NOTE_AREA_LABELS, type NoteArea } from "@shared/notes/areas";
import type { NoteSearchHit } from "@shared/notes/types";
import { Highlight } from "@/foundation/ui/kit/Highlight";
import { noteListStore } from "./store";
import { useKeyedStores } from "@/foundation/ui/store/useStore";
import { useProjects } from "@/features/projects/ui";
import type { Project } from "@shared/projects/types";
import { noteOwnerName } from "./commonNotes";
import { openNoteFromChat, showNote } from "./openNote";
import { EMPTY_ROWS, type PaletteItem, type PaletteRows } from "@/features/palette/ui";
import { useAiHiddenNotes } from "./aiHiddenNotes";
import { pathNaming } from "@/foundation/ui/pathNames";
import { noteHitRow, paletteNoteRows, type PaletteNoteRow } from "./paletteNoteModel";
import { noteRecent } from "./noteRecent";

/** ノートの印（AI に見せないノートは目に斜線。HTML のノートは別の印） */
function noteIcon(area: NoteArea, path: string) {
  if (area === "ai_hidden") return <EyeOff size={15} aria-label={NOTE_AREA_LABELS.ai_hidden} />;
  return noteKindOf(path) === "html" ? <FileCode2 size={15} aria-label="HTML のノート" /> : <StickyNote size={15} aria-label="ノート" />;
}

export function usePaletteNotes(enabled: boolean): PaletteRows {
  const { projects, projectsById } = useProjects();
  const ids = projects.map((p) => p.id);
  // AI に見せないノートは使えるときだけ読む（使えなければ欄も出さない）
  const hiddenReady = useAiHiddenNotes().state === "ready";
  const notes = useKeyedStores(noteListStore("notes"), enabled ? ids : [], { active: enabled });
  const hidden = useKeyedStores(noteListStore("ai_hidden"), enabled && hiddenReady ? ids : [], { active: enabled && hiddenReady });
  if (!enabled) return EMPTY_ROWS;
  const listOf = (area: NoteArea, id: number) => (area === "notes" ? notes(id) : hiddenReady ? hidden(id) : null)?.data?.entries ?? [];
  const lists = ids.flatMap((projectId) => NOTE_AREAS.map((area) => ({ projectId, area, entries: listOf(area, projectId) })));
  // 照合の名前は行に見えている名前（ぴったり・頭から合うか）、ノートのフォルダからのパスはほかの言い方（フォルダの名前でも探せる）
  const items = paletteNoteRows(lists, (id) => noteOwnerName(projectsById.get(id)), pathNaming).map((row) => ({ ...itemOf(row, row.label), text: row.label, aliases: [row.text], recent: noteRecent(row.projectId, row.area, row.path) }));
  return { items };
}

/**
 * ⌘K の行（押したときの開き方: AI の open_note・ノートのリンクと同じ関数 showNote。ふつうはそのプロジェクトのツールパネルのノート、
 * 見えないプロジェクト（共通のノート）はいま見ているプロジェクトのツールパネル、全ノートの画面を見ていればその中。AI に見せないノートはその置き場として開く）
 */
function itemOf(row: PaletteNoteRow, label: PaletteItem["label"]): PaletteItem {
  return {
    key: row.key,
    label,
    text: row.text,
    hint: row.hint,
    icon: noteIcon(row.area, row.path),
    run: () => showNote(row.projectId, row.path, { line: row.line, area: row.area }),
    // ⌘Enter はノートの別ウィンドウ（ノート内の文言の行も、そのノートのウィンドウ。行へは移らない）
    openInWindow: () => openNoteFromChat({ projectId: row.projectId, area: row.area, path: row.path, chatId: null, place: "window" }),
  };
}

/** ノートの中の文で見つかった 1 行を、⌘K の行にする（押すとそのプロジェクトのノートのタブでノートを開き、その行へ移る） */
export function noteTextItem(hit: NoteSearchHit, projectsById: ReadonlyMap<number, Project>): PaletteItem {
  const row = noteHitRow(hit, noteOwnerName(projectsById.get(hit.project_id)), pathNaming);
  return itemOf(row, <Highlight text={hit.text} marks={[[hit.match_start, hit.match_end]]} />);
}
