// 全ノートの画面の状態と操作（欄の並び・右のタブの欄・探す文・選んでいる欄・新しいノートの頼み。欄の中は useNoteSection。描くのは AllNotesPage）
import { useState } from "react";
import { useCommandHandler } from "@/foundation/ui/commands";
import { setFold } from "@/foundation/ui/hooks/useFold";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { usePanel } from "@/features/panel/ui";
import { useAllViewProjects } from "@/features/projects/ui";
import { storage } from "@/features/notes/ui/storage";
import { invalidateNoteList, useNoteList } from "@/features/notes/ui/store";
import type { NoteArea } from "@shared/notes/areas";
import { useAiHiddenNotes } from "@/features/notes/ui/aiHiddenNotes";
import { COMMON_NOTES_LABEL, useCommonNotes } from "@/features/notes/ui/commonNotes";
import { ALL_NOTES_PANEL_KEY, focusedNote, openNoteInPanel, shownNotePath } from "@/features/notes/ui/notePanel";
import { shownNoteViews } from "@/features/notes/ui/newNote";
import { sectionKey } from "@/features/notes/ui/tree/noteMoveModel";
import { ALL_NOTES_FOLD_PLACE, allNotesOwners, allNotesSections, newNoteSectionKey } from "./allNotesModel";

/** 全ノートの画面の状態と操作（AllNotesPage が描く） */
export function useAllNotesPage() {
  // 右の欄（どのプロジェクトのノートも 1 つの欄に開く。いつも開いておく）
  const panel = usePanel("notes", "all");
  // 一覧の選んでいる行 = ピントのあるペインで表示中のノート
  const shown = focusedNote(panel);
  const shownPathIn = (id: number, area: NoteArea) => shownNotePath(shown, id, area);
  const [query, setQuery] = useState("");
  const [, setListHidden] = useSetting(storage.settings.listHidden);
  const common = useCommonNotes();
  const hidden = useAiHiddenNotes();
  // 共通は上の共通のノートの欄で出す（プロジェクトの欄には入らない。id は使えるかと一緒に共通のノートの設定から読む）
  const { projects } = useAllViewProjects();
  const sections = allNotesSections(common.state === "ready" ? { projectId: common.projectId, title: COMMON_NOTES_LABEL } : null, projects, hidden.state === "ready");
  // 取り直しの印は共通のノートの欄で出す（プロジェクトの欄は開いたものだけが読む）
  const commonList = useNoteList(common.state === "ready" ? common.projectId : 0, common.state === "ready");
  // 選んでいる欄（押した欄 = sectionKey。ほかの欄で選んだ行はその欄が外す）
  const [activeSection, setActiveSection] = useState<string | null>(null);
  // キーの「新しいノート」（notes.newNote）の頼み: この画面が出ている間はいつも受け、選んでいる欄（なければ表示中のノートの欄・いちばん上の欄）が作る
  const [newNoteRequest, setNewNoteRequest] = useState(false);
  useCommandHandler(shownNoteViews, () => {
    const key = newNoteSectionKey(sections, activeSection, shown);
    if (key === null) return false;
    // 作るのは一覧の中の欄なので、隠していたら出す。AI に見せないノートの行に作るなら、入っている持ち主の見出しも開く（useNoteTab と同じ）
    setListHidden(false);
    const owner = allNotesOwners(sections).find((o) => o.hidden && sectionKey(o.hidden.projectId, o.hidden.area) === key);
    if (owner) setFold(ALL_NOTES_FOLD_PLACE, owner.notes.foldKey, true);
    setNewNoteRequest(true);
  });
  const newNoteSection = newNoteRequest ? newNoteSectionKey(sections, activeSection, shown) : null;

  /** ノートを右のタブの欄に開く（どの欄のノートも同じ欄に。タブは開いたノートのプロジェクトと置き場を持つ） */
  const open = (id: number, area: NoteArea, path: string, newTab: boolean) => openNoteInPanel(id, area, path, newTab, ALL_NOTES_PANEL_KEY);
  // 欄でノート・フォルダを作ったら、探している文を消して一覧を出す（作った行を見せる）
  const onCreated = () => {
    setQuery("");
    setListHidden(false);
  };
  // すべての欄を取り直す（閉じている欄は、開いたときに読む）
  const refresh = () => {
    for (const s of sections) invalidateNoteList(s.projectId, s.area);
  };
  return { activeSection, common, hidden, newNoteSection, onCreated, open, panel, query, refresh, refreshing: commonList.loading, sections, setActiveSection, setNewNoteRequest, setQuery, shownPathIn };
}
