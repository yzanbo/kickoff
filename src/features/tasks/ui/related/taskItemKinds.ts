// 開くものの種類ごとの、タブの開き方（種類を足したら、ここに行を足さないと型検査で止まる）。どれも、もう開いていればそのタブを表示する
import { openPlacedFile, placedFileTabOf } from "@/features/files/ui";
import { ciRunTab, githubItemTab } from "@/features/github/ui";
import { noteTabOf, showNoteChat } from "@/features/notes/ui";
import { browserTab, openTab, panelStateOf, reopenOf, showTab, type PanelTab } from "@/features/panel/ui";
import type { TaskItem, TaskPlace } from "./taskItem";

type ItemOf<K extends TaskItem["kind"]> = Extract<TaskItem, { kind: K }>;

const OPENERS = {
  note: (panel, projectId, { area, path, common, showChat }) => {
    if (showChat) showNoteChat();
    openTab(panel, noteTabOf({ chatId: null, projectId: common ?? projectId, area, path }));
  },
  file: (panel, projectId, { worktree, path, line }) => void openPlacedFile(panel, { projectId, worktree }, { path, line }),
  githubItem: (panel, projectId, { itemKind, number }) => openTab(panel, githubItemTab({ projectId, itemKind, number })),
  ciRun: (panel, projectId, { runId, jobId }) => {
    const tab = ciRunTab({ projectId, runId, jobId });
    openTab(panel, tab, reopenOf(tab));
  },
  browser: (panel, _projectId, { url }) => {
    // ページの中で移っても url は開いたときのまま（いまのページは current）なので、押した URL と比べられる
    const opened = panelStateOf(panel).tabs.find((t) => t.kind === "browser" && t.url === url);
    if (opened) showTab(panel, opened.key);
    else openTab(panel, browserTab(url));
  },
} satisfies { [K in TaskItem["kind"]]: (panel: string, projectId: number, item: ItemOf<K>) => void };

/** 欄 panel に、そのもののタブを開く */
export const openItemTab = (panel: string, projectId: number, item: TaskItem): void =>
  (OPENERS[item.kind] as (panel: string, projectId: number, item: TaskItem) => void)(panel, projectId, item);

/** 開くもののタブ（見分けに使う） */
function tabOfItem(projectId: number, item: TaskItem): PanelTab {
  switch (item.kind) {
    case "note":
      return noteTabOf({ chatId: null, projectId: item.common ?? projectId, area: item.area, path: item.path });
    case "file":
      return placedFileTabOf({ projectId, worktree: item.worktree }, { path: item.path });
    case "githubItem":
      return githubItemTab({ projectId, itemKind: item.itemKind, number: item.number });
    case "ciRun":
      return ciRunTab({ projectId, runId: item.runId });
    case "browser":
      return browserTab(item.url);
  }
}

/** タブが見せているものの見分け（外に出したウィンドウを、同じものを押したときに前に出すため）。ブラウザのキーは開くたびに変わるので、開いたときの URL で見る */
export const showingKeyOf = ({ projectId, number }: TaskPlace, tab: PanelTab): string => `task:${projectId}:${number}:${tab.kind === "browser" ? `browser:${tab.url}` : tab.key}`;

export const showingKeyOfItem = (place: TaskPlace, item: TaskItem): string => showingKeyOf(place, tabOfItem(place.projectId, item));
