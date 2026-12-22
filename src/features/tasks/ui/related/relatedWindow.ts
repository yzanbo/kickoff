// タスク関連ウィンドウ: タスクの画面から開いたもの（ノート・コード・PR・Issue・CI・ブラウザ）を、タスクの画面を残したままタブで並べる別ウィンドウ。
// タスクごとに 1 つを使い回し（行き先がプロジェクトと番号だけなので、もう開いていればメインプロセスがそのウィンドウを前に出す）、いつも Kickoff の本体より前に置く。
// 開く頼みの受け渡しは土台の windowRequests.ts
import { openPopout, popoutPath } from "@/foundation/ui/navigation/popout";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { createWindowRequests } from "@/foundation/ui/navigation/windowRequests";
import { declareWindowPanel, mapTabs, ownScopedPanelsOnly, panelKey, windowScope, type WindowScope } from "@/features/panel/ui";
import { followPlacedFiles } from "@/features/files/ui";
import { movedNoteTab } from "@/features/notes/ui";
import { relatedTitle } from "./relatedModel";
import type { TaskItem, TaskPlace } from "./taskItem";
import { openItemTab } from "./taskItemKinds";

/** タスクの見分け（頼みの宛先） */
const placeKey = ({ projectId, number }: TaskPlace): string => `${projectId}:${number}`;

/** 欄の範囲（前方一致で自分の欄かを見るので、番号の後ろに区切りを置き、13 と 134 を取り違えない） */
export const relatedScope = ({ projectId, number }: TaskPlace): WindowScope => windowScope(projectId, `task-${number}-`);

/** 頼み（宛先はタスク。中身は開くもの） */
const requests = createWindowRequests<TaskItem>("taskRelated");

// そのタスクを消すとき、一緒に確かめて閉じる別ウィンドウの行き先の頭
export const taskWindowHeads = ({ projectId, number }: TaskPlace): string[] => [popoutPath({ kind: "taskRelated", projectId, number })];

/** このウィンドウがタスク関連ウィンドウなら、どのタスクのものか */
let here: string | null = null;

/**
 * そのタスクの関連ウィンドウに、タブで開く（name はウィンドウの初めの名前に使うタスクの名前。分からなければ null）。
 * ウィンドウを開けなかったら fallback（いつもの開き先）
 */
export function openTaskItem(place: TaskPlace, name: string | null, item: TaskItem, fallback: () => void): void {
  // 知らせは送ったウィンドウには届かないので、そのウィンドウの中からはじかに開く
  if (here === placeKey(place)) return openItemTab(panelKey("task", relatedScope(place)), place.projectId, item);
  const request = requests.send(placeKey(place), item);
  void openPopout({ kind: "taskRelated", ...place }, relatedTitle(place.number, name)).then((opened) => {
    if (opened) return;
    request.settle();
    fallback();
  });
}

/** タスク関連ウィンドウ: 自分の欄だけを持ち、頼みを受け始め、ほかのウィンドウで動かしたノート・コードのタブを付け替える。やめるときは返り値を呼ぶ */
export function startRelatedWindow(place: TaskPlace): () => void {
  const panel = panelKey("task", relatedScope(place));
  // このウィンドウが書くのは自分の欄だけ（ツールパネルの保存を、起動したときに読んだ古い写しで上書きしない）
  ownScopedPanelsOnly(relatedScope(place));
  here = placeKey(place);
  const offs = [
    declareWindowPanel(panel),
    onWindowMessage("noteMoved", (m) => mapTabs("note", movedNoteTab(m), [panel])),
    followPlacedFiles(panel),
    requests.receive(placeKey(place), (item) => openItemTab(panel, place.projectId, item)),
  ];
  return () => {
    here = null;
    for (const off of offs) off();
  };
}
