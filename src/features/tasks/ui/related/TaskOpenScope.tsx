import type { ReactNode } from "react";
import { LinkOpenerProvider } from "@/foundation/ui/external/LinkOpenerProvider";
import { OpenScopeProvider, openWithin, type OpenScope } from "@/foundation/ui/navigation/openScope";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { openTaskItem } from "./relatedWindow";
import { taskItemOf, type TaskPlace } from "./taskItem";

/**
 * このタスクの開く範囲: 同じプロジェクトのノート・コード・PR・Issue・CI・ブラウザと、共通のノートを、タスク関連ウィンドウで開く。チャットとタスクは受けない（本体で開く）。
 * 別ウィンドウを開けない所（ブラウザで開いた画面）では何も受けず、いつもの開き先のまま
 */
export function taskOpenScope(place: TaskPlace, name: string | null): OpenScope {
  return {
    label: "タスク関連ウィンドウ",
    accepts: (target) => canPopout() && taskItemOf(target, place.projectId) !== null,
    open: (target) => {
      const item = taskItemOf(target, place.projectId);
      if (item) openTaskItem(place, name, item, () => void openWithin(null)(target));
    },
  };
}

/** 中で押したものを、このタスクの関連ウィンドウで開く（name はウィンドウの初めの名前に使うタスクの名前。分からなければ null） */
export function TaskOpenScope({ projectId, number, name, children }: TaskPlace & { name: string | null; children: ReactNode }) {
  return (
    <OpenScopeProvider value={taskOpenScope({ projectId, number }, name)}>
      {/* Markdown のリンクの開き方はこの部品が作るので、範囲の中に置き直す */}
      <LinkOpenerProvider projectId={projectId}>{children}</LinkOpenerProvider>
    </OpenScopeProvider>
  );
}
