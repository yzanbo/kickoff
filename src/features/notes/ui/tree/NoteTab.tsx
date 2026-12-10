import { EyeOff, FileCode2, FilePlus, FolderOpen, Globe, StickyNote } from "lucide-react";
import type { NoteArea } from "@shared/notes/areas";
import { useCommandKeyProps } from "@/foundation/ui/commands";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { canOpenExternal } from "@/foundation/ui/external/native";
import { Panel, type PanelFrame } from "@/features/panel/ui";
import { useProjects } from "@/features/projects/ui";
import { COMMON_NOTES_EMPTY_HINT, COMMON_NOTES_LABEL, noteOwnerName } from "@/features/notes/ui/commonNotes";
import { newNoteCommand, useNewNoteKeyReaches } from "@/features/notes/ui/newNote";
import { NoteSplit } from "./NoteSplit";
import { NoteHiddenUnavailableRow, NoteSection, NoteSectionNotice } from "./NoteSection";
import type { NoteMoveTarget } from "./NoteListMenu";
import type { NoteSectionFold } from "./useNoteSection";
import { useNoteTab, type NoteTabProps } from "./useNoteTab";
import { sectionKey } from "./noteMoveModel";
import { AI_HIDDEN_NOTES_EMPTY_HINT, AI_HIDDEN_NOTES_LABEL } from "@/features/notes/ui/aiHiddenNotes";

/** 右の欄は画面そのものなので、閉じる・幅を変えるなどの道具を出さない */
const FIXED_FRAME: PanelFrame = { fixed: true };

/** 共通のノートの欄の開閉（どのプロジェクトのツールパネルでも同じ覚え） */
const COMMON_FOLD: NoteSectionFold = { place: "notes", key: "common" };

/**
 * プロジェクトの「ノート」の画面（左にノートの欄を並べた一覧、右に開いたノート。枠は NoteSplit）。ツールパネルとその画面だけの別ウィンドウで使う。
 * 一覧のいちばん上に折りたためる「共通のノート」の持ち主（どのプロジェクトにも属さないノート。見えないプロジェクトのノート）、その下にこのプロジェクトの持ち主（NoteSection。欄ごとに選択・作る・名前の変更を持つ）。
 * どちらも見出しの中の先頭に、同じ持ち主の「AI に見せないノート」の行（初めは閉じる）を置き、その下にふつうのノートを並べる。共通の画面では共通のノートの持ち主だけ。
 * ノートはプロジェクトの外（設定の親フォルダの下の、プロジェクトごとのフォルダ）の Markdown。openNote はツールパネルで開くよう頼まれたノート（チャットの「ノートに追加」・⌘K から。
 * 行があればそのノートで移る。開いたら頼みを片付ける）。右は開いたノートをタブで並べるパネル（notes。チャットのパネルと同じく、タブのドラッグで上下・左右に分けられる）で、
 * どの欄のノートもここに開く（タブはノートのプロジェクトを持つ）。欄の間はドラッグ・右クリックで、ノートのチャットごと移せる。最後に表示したこのプロジェクトのノートは storage.ts の selected に覚え、次に開いたときに開き直す
 */
export function NoteTab(props: NoteTabProps) {
  const { projectId } = props;
  const t = useNoteTab(props);
  const { common, hidden, list, panel } = t;
  const projectName = noteOwnerName(useProjects().projectsById.get(projectId));
  // 共通の画面のノートのタブ（このプロジェクト = 共通）は、共通のノートの欄だけ（同じ中身を 2 つ並べない）
  const inCommon = common.state === "ready" && common.projectId === projectId;
  // 欄に共通で渡すもの（開く先・探す文・選んでいる欄）
  const sectionOf = (id: number, area: NoteArea) => ({
    projectId: id,
    area,
    shownPath: t.shownPathIn(id, area),
    onOpen: t.open,
    query: t.query,
    active: t.activeSection === sectionKey(id, area),
    onActivate: () => t.setActiveSection(sectionKey(id, area)),
    onCreated: t.onCreated,
    newNoteRequest: t.newNoteSection === sectionKey(id, area),
    onNewNoteRequestTaken: () => t.setNewNoteRequest(false),
  });
  // キーの「新しいノート」は、届いた画面の選んでいる欄の、選んでいる行のフォルダに作るので、空の画面の「新しいノート」（このプロジェクトの欄の根に作る）と
  // 同じに動くときだけキーを添える（メインのウィンドウで scope があるのはツールパネルだけ。ノートがまだなければ、選んでいる行もない）
  const newNoteKeyReaches = useNewNoteKeyReaches(props.scope !== undefined);
  const newNoteKeyProps = useCommandKeyProps(newNoteKeyReaches && !t.hasTree && t.activeSection === sectionKey(projectId, "notes") ? newNoteCommand.value : []);
  // 持ち主の見出しの中の先頭の「AI に見せないノート」の行（使えなければ薄い行に ⚠、分かるまでは出さない）。同じ持ち主のふつうのノートとの間で動かせる。
  // 開閉の覚えは持ち主の id ごと（共通の分はどのプロジェクトのツールパネルでも同じ）
  const commonId = common.state === "ready" ? common.projectId : null;
  const toNotesOf = (id: number): NoteMoveTarget =>
    id === commonId
      ? { projectId: id, area: "notes", name: COMMON_NOTES_LABEL, label: "共通のノートへ移す" }
      : { projectId: id, area: "notes", name: projectName || "このプロジェクト", label: "このプロジェクトのノートへ移す" };
  // 使えない間も、いつもの「AI に見せないノートへ移す」を押せない形で残す（消えて戸惑わないように）
  const toHiddenOf = (id: number): NoteMoveTarget[] =>
    hidden.state === "loading" ? [] : [{ projectId: id, area: "ai_hidden", name: AI_HIDDEN_NOTES_LABEL, label: `${AI_HIDDEN_NOTES_LABEL}へ移す`, disabled: hidden.state === "unavailable" }];
  const hiddenRowOf = (id: number) =>
    hidden.state === "unavailable" ? (
      <NoteHiddenUnavailableRow message={hidden.message} />
    ) : (
      hidden.state === "ready" && (
        <NoteSection
          {...sectionOf(id, "ai_hidden")}
          asRow
          title={AI_HIDDEN_NOTES_LABEL}
          icon={EyeOff}
          fold={{ place: "notes", key: `h${id}`, defaultOpen: false }}
          moveTargets={[toNotesOf(id)]}
          emptyHint={AI_HIDDEN_NOTES_EMPTY_HINT}
          showTrash={id === commonId}
        />
      )
    );
  const main =
    panel.tabs.length > 0 ? (
      <Panel panel={panel} frame={FIXED_FRAME} />
    ) : (
      list.data && (
        <EmptyState
          icon={StickyNote}
          title={t.hasTree ? "ノートを選んでください" : "ノートはまだありません"}
          actions={
            <>
              <button className="btn btn-primary" {...newNoteKeyProps} onClick={() => void t.emptyActions.createNote("")}>
                <FilePlus size={14} aria-hidden /> 新しいノート
              </button>
              <button className="btn" onClick={() => void t.emptyActions.createNote("", "html")}>
                <FileCode2 size={14} aria-hidden /> 新しい HTML ノート
              </button>
              {canOpenExternal() && list.data.exists && (
                <button className="btn" onClick={() => void t.reveal()}>
                  <FolderOpen size={14} aria-hidden /> Finder で開く
                </button>
              )}
            </>
          }
        >
          <p>{inCommon ? "共通のノートは、どのプロジェクトにも属さないフォルダ" : "このプロジェクトのノートは、プロジェクトの外のフォルダ"}に Markdown（HTML のノートは HTML）で保存します。チャットの文を右クリックして「ノートに追加」でも作れます（AI に要約させることもできます）。</p>
          <p className="muted small note-dir" title={list.data.dir}>
            保存先: {list.data.dir}
          </p>
        </EmptyState>
      )
    );
  return (
    <NoteSplit refreshing={list.loading} onRefresh={t.refresh} query={t.query} onQuery={t.setQuery} main={main}>
      {/* いちばん上に共通のノート（どのプロジェクトからも同じ中身）、その下にこのプロジェクト（どちらも中の先頭に AI に見せないノートの行） */}
      {common.state === "unavailable" && <NoteSectionNotice title={COMMON_NOTES_LABEL} icon={Globe} fold={COMMON_FOLD} message={common.message} />}
      {common.state === "ready" && (
        <NoteSection
          {...sectionOf(common.projectId, "notes")}
          title={COMMON_NOTES_LABEL}
          icon={Globe}
          fold={COMMON_FOLD}
          moveTargets={[...(inCommon ? [] : [toNotesOf(projectId)]), ...toHiddenOf(common.projectId)]}
          emptyHint={COMMON_NOTES_EMPTY_HINT}
          showTrash
          {...(inCommon ? { renameRequest: t.renameRequest, onRenameRequestTaken: () => t.setRenameRequest(null) } : {})}
        >
          {hiddenRowOf(common.projectId)}
        </NoteSection>
      )}
      {!inCommon && (
        <NoteSection
          {...sectionOf(projectId, "notes")}
          title={projectName || "このプロジェクト"}
          icon={StickyNote}
          fold={{ place: "notes", key: `p${projectId}` }}
          moveTargets={[...(commonId !== null ? [toNotesOf(commonId)] : []), ...toHiddenOf(projectId)]}
          emptyHint="まだノートはありません。見出しの ＋ から作るか、チャットの文を右クリックして「ノートに追加」で作れます。"
          renameRequest={t.renameRequest}
          onRenameRequestTaken={() => t.setRenameRequest(null)}
        >
          {hiddenRowOf(projectId)}
        </NoteSection>
      )}
    </NoteSplit>
  );
}
