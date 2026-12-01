// ノートのタブの状態と操作（欄を並べる一覧・右のタブの欄・URL の頼み・最後に表示したノート。欄の中は useNoteSection。描くのは NoteTab）
import { useEffect, useEffectEvent, useState } from "react";
import { navigate } from "@/foundation/ui/navigation/router";
import { storage } from "@/features/notes/ui/storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { noteListStore, notesStore, useNoteList } from "@/features/notes/ui/store";
import { noteKeyPath, noteOfKeyPath, type NoteArea } from "@shared/notes/areas";
import { useAiHiddenNotes } from "@/features/notes/ui/aiHiddenNotes";
import { usePanel, type PanelScope } from "@/features/panel/ui";
import { confirmLeaveNotesUnder } from "@/features/notes/ui/noteLeave";
import { focusedNote, notePanelKey, openNoteInPanel } from "@/features/notes/ui/notePanel";
import { requestNoteReveal } from "@/features/notes/ui/noteReveal";
import { useCommonNotes } from "@/features/notes/ui/commonNotes";
import { openExternal } from "@/foundation/ui/external/native";
import { followMovedNote, useNoteActions } from "./useNoteActions";
import { usePruneNoteChatStartDrafts } from "@/features/notes/ui/chat/noteChatStartDraft";
import { revealNoteFolders } from "./useNoteFolders";

/** 選んでいる欄の見分け（プロジェクトと置き場） */
export const sectionKey = (projectId: number, area: NoteArea) => `${projectId}:${area}`;

/** ノートのタブに渡すもの */
export interface NoteTabProps {
  projectId: number;
  openNote?: string;
  openNoteLine?: number;
  /** 右のタブの欄を覚える範囲（なければプロジェクト。右サイドバーのノートは、真ん中のノートのタブと別の範囲） */
  scope?: PanelScope;
  /** openNote を開いたとき（あれば URL を書き換えない。右サイドバーは頼みを片付けるだけで、画面を移らない） */
  onOpenedNote?: () => void;
}

/** ノートのタブの状態と操作（NoteTab が描く） */
export function useNoteTab({ projectId, openNote, openNoteLine, scope, onOpenedNote }: NoteTabProps) {
  const list = useNoteList(projectId);
  // Kickoff の外で動かした・消したノートの、ノートのチャットの最初の指示の書きかけを片付ける
  usePruneNoteChatStartDrafts(projectId, list.data);
  const panelKeyOf = notePanelKey(projectId, scope);
  // 右の欄はいつも開いておく（タブがなければ案内。欄の決まりの alwaysOpen）
  const panel = usePanel("notes", scope ?? projectId);
  // 一覧の選んでいる行 = ピントのあるペインで表示中のノート（共通のノートのこともある）
  const shown = focusedNote(panel);
  const shownPathIn = (id: number, area: NoteArea) => (shown?.projectId === id && shown.area === area ? shown.path : "");
  const [remembered, setRemembered] = useSetting(storage.settings.selected(projectId));
  const [query, setQuery] = useState("");
  // 作ったら隠した一覧を出す（隠す・出すのは NoteSplit）
  const [, setListHidden] = useSetting(storage.settings.listHidden);
  const common = useCommonNotes();
  const hidden = useAiHiddenNotes();
  // 選んでいる欄（押した欄 = プロジェクトと置き場。ほかの欄で選んだ行はその欄が外す）
  const [activeSection, setActiveSection] = useState(sectionKey(projectId, "notes"));
  // 空の画面の「新しいノート」で作ったノート（プロジェクトの欄が受け取って名前を変え始める）
  const [renameRequest, setRenameRequest] = useState<string | null>(null);

  /** ノートを右のタブの欄に開く（どの欄のノートも同じ欄に。タブは開いたノートのプロジェクトと置き場を持つ） */
  const open = (id: number, area: NoteArea, path: string, newTab: boolean) => openNoteInPanel(id, area, path, newTab, panelKeyOf);

  // 最後に表示したこのプロジェクトのノート（AI に見せないノートも。置き場を含めた noteKeyPath）を覚え、タブがないまま開いたら（アプリを開き直したとき）そのノートを開き直す
  // （覚えるのはこのプロジェクトのノートだけ。覚え直すのは表示したノートが変わったときだけ。開き直すのは一覧が届いたときだけ）
  const rememberShown = useEffectEvent((keyPath: string) => {
    if (keyPath !== remembered) setRemembered(keyPath);
  });
  const shownHere = shown?.projectId === projectId ? noteKeyPath(shown.area, shown.path) : "";
  useEffect(() => {
    if (shownHere) rememberShown(shownHere);
  }, [shownHere]);
  const entriesLoaded = list.data !== undefined;
  const reopenRemembered = useEffectEvent(async () => {
    if (openNote || panel.tabs.length > 0 || !remembered) return;
    const at = noteOfKeyPath(remembered);
    // AI に見せないノートの欄は閉じていると一覧を読まないので、ここで読む（使えなければ開かない）
    const entries = at.area === "notes" ? list.data?.entries : await noteListStore(at.area).reload(projectId).then((l) => l.entries, () => undefined);
    if (entries?.some((e) => e.path === at.path && !e.dir)) void open(projectId, at.area, at.path, true);
  });
  useEffect(() => {
    if (entriesLoaded) void reopenRemembered();
  }, [entriesLoaded]);

  // URL で来たノート（このプロジェクトのもの）を新しいタブで開いて（開いていればそのタブ）、URL から外す（チャットの「ノートに追加」のあと）。
  // 行があれば（⌘K の「ノート内の文言」）、開いたノートでその行へ移る
  const openFromUrl = useEffectEvent((path: string, line: number | undefined) => {
    if (line) requestNoteReveal(projectId, "notes", path, line);
    void open(projectId, "notes", path, true);
    revealNoteFolders(projectId, "notes", path);
    notesStore.invalidate(projectId);
    if (onOpenedNote) onOpenedNote();
    else navigate({ name: "project", id: projectId, tab: "notes" }, { replace: true });
  });
  useEffect(() => {
    if (openNote) openFromUrl(openNote, openNoteLine);
  }, [openNote, openNoteLine]);

  // 欄でノート・フォルダを作ったら、探している文を消して一覧を出す（作った行を見せる）
  const onCreated = () => {
    setQuery("");
    setListHidden(false);
  };
  // 空の画面の「新しいノート」（このプロジェクトの根に作り、右に開いて、欄の行で名前を変え始める）
  const emptyActions = useNoteActions(projectId, "notes", {
    onCreated: (path) => {
      onCreated();
      setActiveSection(sectionKey(projectId, "notes"));
      void open(projectId, "notes", path, true);
      setRenameRequest(path);
    },
    beforeChange: (path) => confirmLeaveNotesUnder(projectId, "notes", path),
    onMoved: (from, to) => followMovedNote({ projectId, area: "notes", from, to }),
  });
  const reveal = () => openExternal({ kind: "reveal", path: list.data?.dir ?? "" });
  const refresh = () => {
    const ids = [projectId, ...(common.state === "ready" ? [common.projectId] : [])];
    for (const id of ids) {
      notesStore.invalidate(id);
      if (hidden.state === "ready") noteListStore("ai_hidden").invalidate(id);
    }
  };
  const hasTree = Boolean(list.data?.entries.length);
  return { activeSection, common, emptyActions, hidden, hasTree, list, onCreated, open, panel, query, refresh, renameRequest, reveal, setActiveSection, setQuery, setRenameRequest, shownPathIn };
}
