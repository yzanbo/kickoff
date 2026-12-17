// 一覧のいちばん上の「取り込み待ち」（DB にない番号付きのフォルダ。あるときだけ）: 行ごとの［控えから戻す］［取り込む］と、見出しの［まとめて取り込む］。
// 自動では取り込まない（AI もシェルで控えを書けるので、押すのは人だけ）
import { FolderInput } from "lucide-react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { stepProgress } from "@shared/tasks/flow";
import { importStateOf } from "@shared/tasks/importing";
import type { PendingFolder } from "@shared/tasks/types";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { TaskStateBadge } from "@/features/chat/ui";
import { importableOf, importLabelOf } from "./pendingModel";
import { foldKey } from "./foldModel";
import type { TaskListState } from "./useTaskList";

/** 行（番号・名前・控えのステップの進み・取り込んだあとの状態・ボタン。同じ番号のタスクがあれば、ボタンの代わりにそう出す）。行そのものは押せない */
function PendingRow({ s, folder }: { s: TaskListState; folder: PendingFolder }) {
  const progress = folder.backup && stepProgress(folder.backup.steps_checked, folder.backup.steps_total);
  return (
    <div className="task-row task-pending-row" data-tip={`フォルダ「${folder.folder}」`} onContextMenu={(e) => s.menu.open(e, { kind: "pending", folder })}>
      <span className="task-row-number muted">{formatTaskNumber(folder.number)}</span>
      <span className="task-row-main">
        <span className="task-row-name">{folder.name}</span>
        {folder.duplicate && <span className="task-row-reason muted">同じ番号のフォルダがあります</span>}
      </span>
      {progress && (
        <span className="task-row-progress muted" data-tip={`控えのステップ ${progress}（チェック済み / 全部）`}>
          {progress}
        </span>
      )}
      {!folder.duplicate && (
        <>
          <TaskStateBadge state={importStateOf(folder)} />
          <button type="button" className="btn task-pending-btn" data-size="sm" onClick={() => void s.importFolder(folder)}>
            {importLabelOf(folder)}
          </button>
        </>
      )}
    </div>
  );
}

/** 取り込み待ち（はじめは開く。取り込めるものが 2 つ以上なら見出しに［まとめて取り込む］） */
export function PendingSection({ s, pending }: { s: TaskListState; pending: PendingFolder[] }) {
  const key = foldKey.pending(s.projectId);
  return (
    <FoldSection
      look={FOLD_ROW}
      icon={FolderInput}
      label={<span data-tip="「タスク/」にあるのに、まだタスクになっていない番号付きのフォルダ（ゴミ箱から戻した・外から置いたものなど）">取り込み待ち</span>}
      count={pending.length}
      open={s.isOpen(key)}
      onToggle={() => s.toggle(key)}
      actions={
        importableOf(pending).length > 1 && (
          <button type="button" className="btn task-pending-all" data-size="sm" onClick={() => void s.importAll(pending)}>
            まとめて取り込む
          </button>
        )
      }
    >
      {pending.map((folder) => (
        <PendingRow key={folder.folder} s={s} folder={folder} />
      ))}
    </FoldSection>
  );
}
