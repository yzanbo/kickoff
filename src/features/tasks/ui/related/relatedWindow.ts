// タスク関連ウィンドウ: タスクの画面から開いたもの（ノート・コード・PR・Issue・CI・ブラウザ）を、タスクの画面を残したままタブで並べる別ウィンドウ。
// タスクごとに 1 つを使い回し（行き先がプロジェクトと番号だけなので、もう開いていればメインプロセスがそのウィンドウを前に出す）、いつも Kickoff の本体より前に置く
import { focusShowing } from "@/foundation/ui/lib/desktopApp";
import { canPopout, openPopout, parsePopout } from "@/foundation/ui/navigation/popout";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { declareWindowPanel, mapTabs, openTab, ownScopedPanelsOnly, panelKey, windowScope, type WindowScope } from "@/features/panel/ui";
import { followPlacedFiles } from "@/features/files/ui";
import { movedNoteTab } from "@/features/notes/ui";
import { relatedTitle } from "./relatedModel";
import { receiveRequests, relatedAddress, sendRequest, tabWindowAddress, takeHere, type RelatedRequest } from "./relatedRequests";
import type { TaskItem, TaskPlace } from "./taskItem";
import { openItemTab, showingKeyOfItem } from "./taskItemKinds";

/** 欄の範囲（前方一致で自分の欄かを見るので、番号の後ろに区切りを置き、13 と 134 を取り違えない） */
export const relatedScope = ({ projectId, number }: TaskPlace): WindowScope => windowScope(projectId, `task-${number}-`);

/** 欄がタスク関連ウィンドウのものなら、どのタスクか（外に出したタブのウィンドウの欄なら null） */
export function placeOfPanel(panel: string): TaskPlace | null {
  const at = /^task:win-(\d+)-task-(\d+)-$/.exec(panel);
  return at ? { projectId: Number(at[1]), number: Number(at[2]) } : null;
}

/** タスク関連ウィンドウに頼む（name はウィンドウの初めの名前に使うタスクの名前）。受け取られたら true、開けなければ false */
export async function askRelatedWindow({ projectId, number }: TaskPlace, name: string | null, request: RelatedRequest): Promise<boolean> {
  const sent = sendRequest(relatedAddress({ projectId, number }), request);
  if (!(await openPopout({ kind: "taskRelated", projectId, number }, relatedTitle(number, name)))) {
    sent.settle();
    return false;
  }
  await sent.taken;
  return true;
}

/** タスク関連ウィンドウのタブで開く（その中からなら、その場で） */
function openInRelated(place: TaskPlace, name: string | null, item: TaskItem, fallback: () => void): void {
  if (takeHere(relatedAddress(place), { item })) return;
  void askRelatedWindow(place, name, { item }).then((opened) => {
    if (!opened) fallback();
  });
}

/**
 * そのタスクの関連として開く: 外に出したタブが同じものを見せていれば、そのウィンドウを前に出す（行・ジョブへも移る）。なければタスク関連ウィンドウのタブで開く
 * （name はウィンドウの初めの名前に使うタスクの名前。分からなければ null）。ウィンドウを開けなかったら fallback（いつもの開き先）
 */
export function openTaskItem(place: TaskPlace, name: string | null, item: TaskItem, fallback: () => void): void {
  const inRelated = () => openInRelated(place, name, item, fallback);
  const showing = canPopout() ? focusShowing(showingKeyOfItem(place, item)) : undefined;
  if (!showing) return inRelated();
  void showing.then((path) => {
    const route = path === null ? undefined : parsePopout(path);
    if (route?.kind !== "taskRelatedTab") return inRelated();
    const address = tabWindowAddress(route);
    if (!takeHere(address, { item })) sendRequest(address, { item });
  }, inRelated);
}

/** 自分の欄だけを持つ別ウィンドウを始める: 頼みを受け、ほかのウィンドウで動かしたノート・コードのタブを付け替える。やめるときは返り値を呼ぶ */
export function startTaskPanel(panel: string, scope: WindowScope, address: string, projectId: number): () => void {
  // このウィンドウが書くのは自分の欄だけ（ツールパネルの保存を、起動したときに読んだ古い写しで上書きしない）
  ownScopedPanelsOnly(scope);
  const offs = [
    declareWindowPanel(panel),
    onWindowMessage("noteMoved", (m) => mapTabs("note", movedNoteTab(m), [panel])),
    followPlacedFiles(panel),
    receiveRequests(address, (request) => ("tab" in request ? openTab(panel, request.tab) : openItemTab(panel, projectId, request.item))),
  ];
  return () => {
    for (const off of offs) off();
  };
}

/** タスク関連ウィンドウを始める */
export const startRelatedWindow = (place: TaskPlace): (() => void) => startTaskPanel(panelKey("task", relatedScope(place)), relatedScope(place), relatedAddress(place), place.projectId);
