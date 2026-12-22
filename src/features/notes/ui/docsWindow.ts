// 資料のウィンドウ: タスクの資料（ノート）を、タスクの画面を残したまま開く別ウィンドウ。プロジェクトごとに 1 つを使い回し（行き先がプロジェクトだけなので、
// もう開いていればメインプロセスがそのウィンドウを前に出す）、いつも Kickoff の本体より前に置く（メインプロセスの POPOUT_KINDS の docs が親ウィンドウにする）。
// 中はノートの画面の右と同じタブの欄（notes。範囲はプロジェクトごと）で、2 つ目からはタブが増える。頼みの受け渡しは土台の windowRequests.ts
import { canPopout, openPopout } from "@/foundation/ui/navigation/popout";
import { closeSelf } from "@/foundation/ui/navigation/popoutDock";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { createWindowRequests } from "@/foundation/ui/navigation/windowRequests";
import { mapTabs, openTab, ownScopedPanelsOnly, panelStateOf, subscribePanels, type ViewScope } from "@/features/panel/ui";
import { currentProjectsIndex } from "@/features/projects/ui";
import type { NoteArea } from "@shared/notes/areas";
import { movedNoteTab, notePanelKey, noteTabOf } from "./notePanel";
import { showNote } from "./openNote";
import { docsWindowTitle, emptiedOut } from "./docsWindowModel";

/** 資料のウィンドウのタブの欄の範囲（ツールパネル・画面だけの別ウィンドウのノートの欄とは別に持つ） */
export const docsScope = (projectId: number): ViewScope => `view-docs-${projectId}`;

/** 資料のウィンドウのタブの欄 */
export const docsPanelKey = (projectId: number): string => notePanelKey(projectId, docsScope(projectId));

/** 資料のウィンドウへの頼み（宛先はプロジェクトの ID。中身は開くノート） */
const requests = createWindowRequests<{ area: NoteArea; path: string }>("docs");

/**
 * ノート（ノートのフォルダからの相対パス）を、そのプロジェクトの資料のウィンドウにタブで開く。別ウィンドウを開けない所（ブラウザ）・開けなかったときは、
 * チャットからでなく開くときと同じ所（ツールパネルのノート）に開く
 */
export function openInDocsWindow(projectId: number, path: string, area: NoteArea = "notes"): void {
  if (!canPopout()) return void showNote(projectId, path, { area });
  const request = requests.send(String(projectId), { area, path });
  void openPopout({ kind: "docs", projectId }, docsWindowTitle(currentProjectsIndex().projectsById.get(projectId)?.name)).then((opened) => {
    if (opened) return;
    request.settle();
    showNote(projectId, path, { area });
  });
}

/**
 * 資料のウィンドウ: 頼みを受け始め、ほかのウィンドウで動かしたノートのタブを付け替え、
 * 最後のタブを閉じたらウィンドウごと閉じる。やめるときは返り値を呼ぶ
 */
export function startDocsWindow(projectId: number): () => void {
  const panel = docsPanelKey(projectId);
  // このウィンドウが書くのは自分の欄だけ（ツールパネルの保存を、起動したときに読んだ古い写しで上書きしない）
  ownScopedPanelsOnly(docsScope(projectId));
  // 動かした知らせはメインのウィンドウの followMovedNote が送る（このウィンドウの店のタブは、メインのウィンドウからは付け替えられない）
  const offMoved = onWindowMessage("noteMoved", (m) => mapTabs("note", movedNoteTab(m), [panel]));
  let count = panelStateOf(panel).tabs.length;
  const offPanels = subscribePanels(() => {
    const now = panelStateOf(panel).tabs.length;
    if (emptiedOut(count, now)) closeSelf();
    count = now;
  });
  const offOpen = requests.receive(String(projectId), ({ area, path }) => openTab(panel, noteTabOf({ chatId: null, projectId, area, path })));
  return () => {
    offOpen();
    offMoved();
    offPanels();
  };
}
