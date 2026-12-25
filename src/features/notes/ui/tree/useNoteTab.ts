// ノートの画面の状態と操作（欄を並べる一覧・右のタブの欄・ツールパネルへの頼み・新しいノートの頼み・最後に表示したノート。欄の中は useNoteSection。描くのは NoteTab）
import { useEffect, useEffectEvent, useState } from "react";
import { useCommandHandler } from "@/foundation/ui/commands";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { storage } from "@/features/notes/ui/storage";
import { setFold } from "@/foundation/ui/hooks/useFold";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { invalidateNoteList, noteListStore, useNoteList } from "@/features/notes/ui/store";
import { noteKeyPath, noteOfKeyPath, type NoteArea } from "@shared/notes/areas";
import { useAiHiddenNotes } from "@/features/notes/ui/aiHiddenNotes";
import { usePanel, type PanelScope } from "@/features/panel/ui";
import { focusedNote, notePanelKey, openNoteInPanel, shownNotePath } from "@/features/notes/ui/notePanel";
import { requestNoteReveal } from "@/features/notes/ui/noteReveal";
import { useCommonNotes } from "@/features/notes/ui/commonNotes";
import { openExternal } from "@/foundation/ui/external/native";
import { followMovedNote, useNoteActions } from "./useNoteActions";
import { usePruneNoteChatStartDrafts } from "@/features/notes/ui/chat/noteChatStartDraft";
import { revealNoteFolders } from "./useNoteFolders";
import { sectionKey } from "./noteMoveModel";
import { noteOwnerFold } from "./noteSectionFold";
import { shownNoteViews } from "@/features/notes/ui/newNote";

/** ノートの画面に渡すもの */
export interface NoteTabProps {
  projectId: number;
  /** ツールパネルで開くよう頼まれたノート（projectId はノートのプロジェクト。共通のノートは見えないプロジェクト。line はそのノートで移る行） */
  openNote?: { projectId: number; area: NoteArea; path: string; line?: number };
  /** 右のタブの欄を覚える範囲（ツールパネル・画面だけの別ウィンドウ。なければプロジェクト） */
  scope?: PanelScope;
  /** ツールパネルで、新しいノートを作るよう頼まれた（キーの notes.newNote。選んでいる欄に作る） */
  newNote?: boolean;
  /** openNote を開いた・newNote を受け取ったとき（ツールパネルの頼みを片付ける） */
  takeRequest?: () => void;
}

/** ノートのタブの状態と操作（NoteTab が描く） */
export function useNoteTab({ projectId, openNote, newNote, scope, takeRequest }: NoteTabProps) {
  const list = useNoteList(projectId);
  // Kickoff の外で動かした・消したノートの、ノートのチャットの最初の指示の書きかけを片付ける
  usePruneNoteChatStartDrafts(projectId, list.data);
  const panelKeyOf = notePanelKey(projectId, scope);
  // 右の欄はいつも開いておく（タブがなければ案内。欄の決まりの alwaysOpen）
  const panel = usePanel("notes", scope ?? projectId);
  // 一覧の選んでいる行 = ピントのあるペインで表示中のノート（共通のノートのこともある）
  const shown = focusedNote(panel);
  const shownPathIn = (id: number, area: NoteArea) => shownNotePath(shown, id, area);
  const [remembered, setRemembered] = useSetting(storage.settings.selected(projectId));
  const [query, setQuery] = useState("");
  // 作ったら隠した一覧を出す（隠す・出すのは NoteSplit）
  const [, setListHidden] = useSetting(storage.settings.listHidden);
  const common = useCommonNotes();
  const hidden = useAiHiddenNotes();
  // 選んでいる欄（押した欄 = プロジェクトと置き場。ほかの欄で選んだ行はその欄が外す）
  const [activeSection, setActiveSection] = useState(sectionKey(projectId, "notes"));
  // 空の画面の「新しいノート」で作ったノート（プロジェクトの欄が受け取って名前を変え始め、終わったら片付ける）
  const [renameRequest, setRenameRequest] = useState<string | null>(null);
  // キーの「新しいノート」（notes.newNote）の頼み。選んでいる欄（いま出ていなければ、このプロジェクトの欄）が受け取って作る
  const [newNoteRequest, setNewNoteRequest] = useState(false);
  const ownerFold = noteOwnerFold(projectId, common.state === "ready" && common.projectId === projectId);
  const shownSections = [sectionKey(projectId, "notes"), ...(hidden.state === "ready" ? [sectionKey(projectId, "ai_hidden")] : []), ...(common.state === "ready" ? [sectionKey(common.projectId, "notes")] : []), ...(common.state === "ready" && hidden.state === "ready" ? [sectionKey(common.projectId, "ai_hidden")] : [])];
  const newNoteSection = !newNoteRequest ? null : shownSections.includes(activeSection) ? activeSection : sectionKey(projectId, "notes");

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

  // 頼まれたノートを新しいタブで開いて（開いていればそのタブ）、頼みを片付ける（チャットの「ノートに追加」・⌘K のあと）。
  // 行があれば（⌘K の「ノート内の文言」）、開いたノートでその行へ移る。一覧は作ったばかりのノートが出るよう読み直す
  const openRequested = useEffectEvent((note: NonNullable<NoteTabProps["openNote"]>) => {
    if (note.line) requestNoteReveal(note.projectId, note.area, note.path, note.line);
    void open(note.projectId, note.area, note.path, true);
    revealNoteFolders(note.projectId, note.area, note.path);
    invalidateNoteList(note.projectId, note.area);
    takeRequest?.();
  });
  useEffect(() => {
    if (openNote) openRequested(openNote);
  }, [openNote]);
  // 作るのは一覧の中の欄なので、隠していたら出す（出さないと頼みが残り、あとで一覧を出したときに作られる）。
  // 選んでいるのが AI に見せないノートの行なら、入っている持ち主の見出しも開く（閉じている間は、その行を描かない）
  const askNewNote = () => {
    setListHidden(false);
    if (activeSection === sectionKey(projectId, "ai_hidden")) setFold(ownerFold.place, ownerFold.key, true);
    else if (common.state === "ready" && activeSection === sectionKey(common.projectId, "ai_hidden")) {
      const commonFold = noteOwnerFold(common.projectId, true);
      setFold(commonFold.place, commonFold.key, true);
    }
    setNewNoteRequest(true);
  };
  // 新しいノートの頼み: メインのウィンドウはツールパネルへの頼み（newNote）で、別ウィンドウ（ツールパネル・この画面だけのウィンドウ）はそのウィンドウのキーで受ける
  const takeNewNote = useEffectEvent(() => {
    askNewNote();
    takeRequest?.();
  });
  useEffect(() => {
    if (newNote) takeNewNote();
  }, [newNote]);
  useCommandHandler(shownNoteViews, askNewNote, isPopoutWindow());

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
      setFold(ownerFold.place, ownerFold.key, true);
      setRenameRequest(path);
    },
    onMoved: (from, to) => followMovedNote({ projectId, area: "notes", from, to }),
  });
  const reveal = () => openExternal({ kind: "reveal", path: list.data?.dir ?? "" });
  const refresh = () => {
    const ids = [projectId, ...(common.state === "ready" ? [common.projectId] : [])];
    for (const id of ids) {
      invalidateNoteList(id);
      if (hidden.state === "ready") invalidateNoteList(id, "ai_hidden");
    }
  };
  const hasTree = Boolean(list.data?.entries.length);
  return { activeSection, common, emptyActions, hidden, hasTree, list, newNoteSection, onCreated, open, panel, query, refresh, renameRequest, reveal, setActiveSection, setNewNoteRequest, setQuery, setRenameRequest, shownPathIn };
}
