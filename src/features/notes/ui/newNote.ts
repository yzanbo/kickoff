// 新しいノート（キーの登録の一覧の項目。既定のキーはなく、⌘K にも出す）。欄の見出しの「新しいノート」と同じく、選んでいる欄の、選んでいる行のフォルダ
// （なければ欄の根）に Markdown のノートを作り、右に開いて名前を変え始める（作るのは欄 = useNoteSection の newNoteRequest）。
// 作る画面: 全ノートの画面ならその中、別ウィンドウはそのウィンドウのノートの画面（なければ何もしない）、ほかは見ているプロジェクトのツールパネルのノート（開いてから頼む）
import { FilePlus } from "lucide-react";
import { commandHandler, commands } from "@/foundation/ui/commands";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { useRoute } from "@/foundation/ui/navigation/router";
import { openNoProjectsGuide, openToolView, projectInView } from "@/features/projects/ui";
import { isAllNotesRoute } from "./allNotes/allNotesView";

/** いま出ているノートの画面が受ける（全ノートの画面と、別ウィンドウの中のノートの画面。メインのウィンドウのツールパネルは openToolView の頼みで受ける） */
export const shownNoteViews = commandHandler();

export const newNoteCommand = commands.item({
  id: "notes.newNote",
  title: "新しいノート",
  group: "操作",
  icon: FilePlus,
  keywords: "あたらしいのーと atarashiinooto あたらしい atarashii のーと noto nooto しんき shinki 新規 メモ memo つくる tsukuru new note",
  windows: "both",
  // 別ウィンドウはノートの画面があるときだけ（ない別ウィンドウでは何もしないので、⌘K にも出さない）
  when: ({ window }) => window === "main" || shownNoteViews.has(),
  run: ({ window, projectId }) => {
    if (shownNoteViews.run()) return;
    // 別ウィンドウにノートの画面が出ていなければ何もしない（メインのウィンドウの後ろで作っても見えないため）
    if (window === "popout") return false;
    const target = projectInView(projectId);
    if (target === undefined) return openNoProjectsGuide();
    openToolView(target, "notes", { kind: "newNote" });
  },
});

/**
 * このキーが、そのノートの画面に届くか（run と同じ振り分け。キーと同じに動くボタンにキーを添えるかを決める）: 別ウィンドウはそのウィンドウのノートの画面、
 * メインのウィンドウはツールパネルのノートだけ（全ノートの画面を出している間は、そちらが受ける）
 */
export function useNewNoteKeyReaches(inToolPanel: boolean): boolean {
  const route = useRoute();
  return isPopoutWindow() || (inToolPanel && !isAllNotesRoute(route));
}
