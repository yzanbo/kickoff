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
import { NoteSection, NoteSectionNotice } from "./NoteSection";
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
 * 一覧のいちばん上に折りたためる「共通のノート」の欄（どのプロジェクトにも属さないノート。見えないプロジェクトのノート）、その下にこのプロジェクトの「AI に見せないノート」の欄
 * （ふつうのノートより上。初めは閉じる）、その下にこのプロジェクトの欄（NoteSection。欄ごとに選択・作る・名前の変更を持つ）。共通の画面では、共通の AI に見せないノートと共通のノート。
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
  // このプロジェクトの AI に見せないノートの欄（共通の画面なら共通の分。使えなければ理由の文だけ、分かるまでは出さない）。同じプロジェクトのふつうのノートとの間で動かせる
  const hiddenFold: NoteSectionFold = { place: "notes", key: `h${projectId}`, defaultOpen: false };
  const toHidden: NoteMoveTarget[] = hidden.state === "ready" ? [{ projectId, area: "ai_hidden", name: AI_HIDDEN_NOTES_LABEL, label: `${AI_HIDDEN_NOTES_LABEL}へ移す` }] : [];
  const toNotes: NoteMoveTarget = { projectId, area: "notes", name: inCommon ? COMMON_NOTES_LABEL : projectName || "このプロジェクト", label: inCommon ? "共通のノートへ移す" : "このプロジェクトのノートへ移す" };
  const hiddenSection =
    hidden.state === "unavailable" ? (
      <NoteSectionNotice title={AI_HIDDEN_NOTES_LABEL} icon={EyeOff} fold={hiddenFold} message={hidden.message} />
    ) : (
      hidden.state === "ready" && (
        <NoteSection {...sectionOf(projectId, "ai_hidden")} title={AI_HIDDEN_NOTES_LABEL} icon={EyeOff} fold={hiddenFold} moveTargets={[toNotes]} emptyHint={AI_HIDDEN_NOTES_EMPTY_HINT} showTrash={inCommon} />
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
      {/* いちばん上に共通のノート（どのプロジェクトからも同じ中身）、その下にこのプロジェクト（AI に見せないノートはふつうのノートより上） */}
      {inCommon && hiddenSection}
      {common.state === "unavailable" && <NoteSectionNotice title={COMMON_NOTES_LABEL} icon={Globe} fold={COMMON_FOLD} message={common.message} />}
      {common.state === "ready" && (
        <NoteSection
          {...sectionOf(common.projectId, "notes")}
          title={COMMON_NOTES_LABEL}
          icon={Globe}
          fold={COMMON_FOLD}
          moveTargets={inCommon ? toHidden : [toNotes]}
          emptyHint={COMMON_NOTES_EMPTY_HINT}
          showTrash
          {...(inCommon ? { renameRequest: t.renameRequest, onRenameRequestTaken: () => t.setRenameRequest(null) } : {})}
        />
      )}
      {!inCommon && hiddenSection}
      {!inCommon && (
        <NoteSection
          {...sectionOf(projectId, "notes")}
          title={projectName || "このプロジェクト"}
          icon={StickyNote}
          fold={{ place: "notes", key: `p${projectId}` }}
          moveTargets={[...(common.state === "ready" ? [{ projectId: common.projectId, area: "notes" as const, name: COMMON_NOTES_LABEL, label: "共通のノートへ移す" }] : []), ...toHidden]}
          emptyHint="まだノートはありません。見出しの ＋ から作るか、チャットの文を右クリックして「ノートに追加」で作れます。"
          renameRequest={t.renameRequest}
          onRenameRequestTaken={() => t.setRenameRequest(null)}
        />
      )}
    </NoteSplit>
  );
}
