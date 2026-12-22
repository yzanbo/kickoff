// 開くものの種類ごとの、タブの開き方（種類を足したら、ここに行を足さないと型検査で止まる）。どれも、もう開いていればそのタブを表示する
import { openPlacedFile } from "@/features/files/ui";
import { ciRunTab, githubItemTab } from "@/features/github/ui";
import { noteTabOf, showNoteChat } from "@/features/notes/ui";
import { browserTab, openTab, panelStateOf, reopenOf, showTab } from "@/features/panel/ui";
import type { TaskItem } from "./taskItem";

type ItemOf<K extends TaskItem["kind"]> = Extract<TaskItem, { kind: K }>;

const OPENERS = {
  note: (panel, projectId, { area, path, showChat }) => {
    if (showChat) showNoteChat();
    openTab(panel, noteTabOf({ chatId: null, projectId, area, path }));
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
