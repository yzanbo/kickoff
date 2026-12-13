// 資料のウィンドウ: タスクの資料（ノート）を、タスクの画面を残したまま開く別ウィンドウ。プロジェクトごとに 1 つを使い回し（行き先がプロジェクトだけなので、
// もう開いていればメインプロセスがそのウィンドウを前に出す）、いつも Kickoff の本体より前に置く（メインプロセスの POPOUT_KINDS の docs が親ウィンドウにする）。
// 中はノートの画面の右と同じタブの欄（notes。範囲はプロジェクトごと）で、2 つ目からはタブが増える。頼みの受け渡しの決め方は docsWindowModel.ts
import { useEffect } from "react";
import { canPopout, openPopout } from "@/foundation/ui/navigation/popout";
import { closeSelf } from "@/foundation/ui/navigation/popoutDock";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import type { AppHost } from "@/foundation/ui/shell/points";
import { mapTabs, openTab, ownScopedPanelsOnly, panelStateOf, subscribePanels, type ViewScope } from "@/features/panel/ui";
import { currentProjectsIndex } from "@/features/projects/ui";
import type { NoteArea } from "@shared/notes/areas";
import { movedNoteTab, notePanelKey, noteTabOf } from "./notePanel";
import { showNote } from "./openNote";
import { createDocsReceiver, createDocsRequests, docsWindowTitle, emptiedOut, type DocsOpen } from "./docsWindowModel";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** 資料のウィンドウでそのノートを開く（そのプロジェクトのウィンドウだけが開き、docsTaken を返す） */
    docsOpen: DocsOpen;
    /** 資料のウィンドウが受け取れるようになった（頼んだウィンドウは、受け取ったと返っていない頼みを送り直す） */
    docsReady: { projectId: number };
    /** 資料のウィンドウが頼みを受け取った（頼んだウィンドウは送り直しをやめる） */
    docsTaken: { id: string };
  }
}

/** 資料のウィンドウのタブの欄の範囲（ツールパネル・画面だけの別ウィンドウのノートの欄とは別に持つ） */
export const docsScope = (projectId: number): ViewScope => `view-docs-${projectId}`;

/** 資料のウィンドウのタブの欄 */
export const docsPanelKey = (projectId: number): string => notePanelKey(projectId, docsScope(projectId));

/** このウィンドウで頼んだもの（どのウィンドウのタスクの画面からも頼むので、ウィンドウごとに持つ） */
const requests = createDocsRequests();

/**
 * ノート（ノートのフォルダからの相対パス）を、そのプロジェクトの資料のウィンドウにタブで開く。別ウィンドウを開けない所（ブラウザ）・開けなかったときは、
 * チャットからでなく開くときと同じ所（ツールパネルのノート）に開く
 */
export function openInDocsWindow(projectId: number, path: string, area: NoteArea = "notes"): void {
  if (!canPopout()) return void showNote(projectId, path, { area });
  const request: DocsOpen = { id: crypto.randomUUID(), projectId, area, path };
  requests.add(request);
  // もう開いているウィンドウはこれで開く。新しく開くウィンドウは受け損ねるので、docsReady で送り直す
  postWindowMessage("docsOpen", request);
  void openPopout({ kind: "docs", projectId }, docsWindowTitle(currentProjectsIndex().projectsById.get(projectId)?.name)).then((opened) => {
    if (opened) return;
    requests.settle(request.id);
    showNote(projectId, path, { area });
  });
}

/** 頼んだウィンドウの受け手（タスクの画面はメインのウィンドウにも、ツールパネル・その画面の別ウィンドウにもあるので両方に置く） */
function useDocsRequests() {
  useEffect(() => {
    const offReady = onWindowMessage("docsReady", (m) => {
      for (const request of requests.resendFor(m.projectId)) postWindowMessage("docsOpen", request);
    });
    const offTaken = onWindowMessage("docsTaken", (m) => requests.settle(m.id));
    return () => {
      offReady();
      offTaken();
    };
  }, []);
}

export const docsRequestsHost: AppHost = { id: "notes.docsRequests", windows: "both", useEffect: useDocsRequests };

/**
 * 資料のウィンドウ: 頼みを受け始め（受け始めてから docsReady を送り、受け損ねた頼みを送り直してもらう）、ほかのウィンドウで動かしたノートのタブを付け替え、
 * 最後のタブを閉じたらウィンドウごと閉じる。やめるときは返り値を呼ぶ
 */
export function startDocsWindow(projectId: number): () => void {
  const panel = docsPanelKey(projectId);
  // このウィンドウが書くのは自分の欄だけ（ツールパネルの保存を、起動したときに読んだ古い写しで上書きしない）
  ownScopedPanelsOnly(docsScope(projectId));
  const receive = createDocsReceiver(projectId);
  const offOpen = onWindowMessage("docsOpen", (m) => {
    const receipt = receive(m);
    if (receipt === "skip") return;
    if (receipt === "open") openTab(panel, noteTabOf({ chatId: null, projectId, area: m.area, path: m.path }));
    postWindowMessage("docsTaken", { id: m.id });
  });
  // 動かした知らせはメインのウィンドウの followMovedNote が送る（このウィンドウの店のタブは、メインのウィンドウからは付け替えられない）
  const offMoved = onWindowMessage("noteMoved", (m) => mapTabs("note", movedNoteTab(m), [panel]));
  let count = panelStateOf(panel).tabs.length;
  const offPanels = subscribePanels(() => {
    const now = panelStateOf(panel).tabs.length;
    if (emptiedOut(count, now)) closeSelf();
    count = now;
  });
  postWindowMessage("docsReady", { projectId });
  return () => {
    offOpen();
    offMoved();
    offPanels();
  };
}
