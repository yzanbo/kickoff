// files がプロジェクトの画面の表（projectViews）に出す画面の中身: ファイル・検索（変更の画面も同じ Page を git が出す）
import type { ViewScope } from "@/features/panel/ui";
import { viewWindowScope, type ProjectViewContext } from "@/features/projects/ui";
import { EditorTab } from "./EditorTab";

/**
 * ファイル・検索・変更の画面の中身（3 つの画面の Page。作業場所を変えたら、選んでいたファイル・検索などは初めからにする）。
 * 開いたファイルのタブは置き場所ごとに別に覚える: ツールパネルは作業場所ごと（画面だけの別ウィンドウは、さらに画面ごと）、チャットの右の欄はチャットと画面ごと
 */
export function EditorViewPage({ view, place, project, chatId, worktree, setWorktree, request, windowed, visible }: ProjectViewContext) {
  const path = worktree ?? undefined;
  const side: ViewScope = windowed ? `${viewWindowScope(project.id, view)}-${worktree ?? "main"}` : `view-side-${project.id}-${worktree ?? "main"}`;
  const panelScope: ViewScope = place === "chatSide" ? `view-${chatId}-${view}` : side;
  return (
    <EditorTab
      key={worktree ?? ""}
      view={view as "files" | "search" | "changes"}
      projectId={project.id}
      repoPath={project.repo_path}
      worktree={path}
      onWorktreeChange={(next) => setWorktree(next ?? null)}
      // 頼まれたファイル・変更は、ツールパネルがその作業場所に切り替えてから渡す（頼みは画面ごとなので、変更の頼みが来るのは「変更」の画面だけ）
      openFile={request?.kind === "file" ? request : undefined}
      openChange={request?.kind === "change" ? request : undefined}
      panelScope={panelScope}
      visible={visible !== false}
    />
  );
}
