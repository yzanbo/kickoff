import { EyeOff, Globe, StickyNote } from "lucide-react";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { Panel, type PanelFrame } from "@/features/panel/ui";
import { AllViewPage } from "@/features/projects/ui";
import { COMMON_NOTES_EMPTY_HINT, COMMON_NOTES_LABEL } from "@/features/notes/ui/commonNotes";
import { NoteHiddenUnavailableRow, NoteSection, NoteSectionNotice } from "@/features/notes/ui/tree/NoteSection";
import { NoteSplit } from "@/features/notes/ui/tree/NoteSplit";
import { ALL_NOTES_FOLD_PLACE, allNotesFoldKey, allNotesMoveTargets, allNotesOwners, type AllNotesSection } from "./allNotesModel";
import { useAllNotesPage } from "./useAllNotesPage";
import { sectionKey } from "@/features/notes/ui/tree/noteMoveModel";
import { AI_HIDDEN_NOTES_EMPTY_HINT } from "@/features/notes/ui/aiHiddenNotes";

/** 右の欄は画面そのものなので、閉じる・幅を変えるなどの道具を出さない */
const FIXED_FRAME: PanelFrame = { fixed: true };

/**
 * 全ノート（左のサイドバーの「全ノート」）: いちばん上に「共通のノート」（どのプロジェクトにも属さないノート）、その下にプロジェクトごとのノートの欄を
 * サイドバーと同じ順に並べ（初めはプロジェクトの欄を閉じ、開いた欄だけが一覧を読む）、右に開いたノートをタブで並べる（ノートのタブと同じ部品）。
 * 持ち主（共通・プロジェクト）の見出しの中の先頭に、その「AI に見せないノート」の行（初めは閉じる。使えなければ薄い行に ⚠ を出し、押すと理由の文）。
 * 欄の間はドラッグ・右クリックの「〜へ移す」で、ノートのチャットごと移せる。いまのプロジェクトはないので、周り（ツールパネル・下のパネル・⌘N）は全プロジェクトの画面と同じ扱い
 */
export function AllNotesPage() {
  const t = useAllNotesPage();
  const { common, hidden, panel, sections } = t;
  // 欄 1 つに渡すもの（持ち主の見出しになるふつうのノートの欄と、その中の AI に見せないノートの行で共通）
  const sectionProps = (s: AllNotesSection) => ({
    projectId: s.projectId,
    area: s.area,
    title: s.title,
    fold: { place: ALL_NOTES_FOLD_PLACE, key: s.foldKey, defaultOpen: s.defaultOpen },
    shownPath: t.shownPathIn(s.projectId, s.area),
    onOpen: t.open,
    query: t.query,
    active: t.activeSection === sectionKey(s.projectId, s.area),
    onActivate: () => t.setActiveSection(sectionKey(s.projectId, s.area)),
    onCreated: t.onCreated,
    newNoteRequest: t.newNoteSection === sectionKey(s.projectId, s.area),
    onNewNoteRequestTaken: () => t.setNewNoteRequest(false),
    moveTargets: allNotesMoveTargets(sections, s, hidden.state === "unavailable"),
    emptyHint: s.area === "ai_hidden" ? AI_HIDDEN_NOTES_EMPTY_HINT : s.common ? COMMON_NOTES_EMPTY_HINT : "まだノートはありません。見出しの ＋ から作れます。",
    showTrash: s.common,
  });
  return (
    // 中のノートの書きかけは、表の項目の置き場所の名前で出す（離れる前に聞く）
    <AllViewPage>
      <NoteSplit
        refreshing={t.refreshing}
        onRefresh={t.refresh}
        query={t.query}
        onQuery={t.setQuery}
        main={
          panel.tabs.length > 0 ? (
            <Panel panel={panel} frame={FIXED_FRAME} />
          ) : (
            <EmptyState icon={StickyNote} title="ノートを選んでください">
              <p>左の欄でノートを押すと、ここに開きます（新しいタブは、右クリックの「新しいタブで開く」）。共通のノートはどのプロジェクトにも属さないノートで、どのチャットの AI からも読み書きできます。プロジェクトの欄は、開くとノートが並びます。</p>
            </EmptyState>
          )
        }
      >
        {common.state === "unavailable" && (
          <NoteSectionNotice title={COMMON_NOTES_LABEL} icon={Globe} fold={{ place: ALL_NOTES_FOLD_PLACE, key: allNotesFoldKey(0, true, "notes") }} message={common.message} />
        )}
        {allNotesOwners(sections).map((o) => (
          <NoteSection key={sectionKey(o.notes.projectId, "notes")} {...sectionProps(o.notes)} icon={o.notes.common ? Globe : StickyNote}>
            {hidden.state === "unavailable" ? (
              <NoteHiddenUnavailableRow message={hidden.message} />
            ) : (
              o.hidden && <NoteSection {...sectionProps(o.hidden)} asRow icon={EyeOff} />
            )}
          </NoteSection>
        ))}
      </NoteSplit>
    </AllViewPage>
  );
}
