import { ClipboardList } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { TaskStateBadge, TaskWaitMark } from "@/features/chat/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { taskDropTargetOf, useTaskTargets, type ChatBucket } from "@/features/chatList/ui";
import { FOLD_SECTION } from "./foldLooks";
import type { HeadContext, HeadLook, HeadTable } from "./BucketTree";
import type { SidebarDropTypes } from "./sidebarDrops";

type Bucket = ChatBucket<PlacedDraft>;
type Fold = Pick<HeadContext, "open" | "toggle">;

/** タスク別の見出しに要るもの（ほかの見出しと同じ数え方・閉じた見出しの数・右クリック。workspaceHeads から渡す） */
export interface TaskHeadsInput {
  projectId: number;
  count: (bucket: Bucket) => number;
  closedCounts: (bucket: Bucket, fold: Fold) => ReactNode;
  headMenu: (bucket: Bucket, lead?: ReactNode) => (e: MouseEvent) => void;
}

/**
 * タスク・タスクなしのまとまり全体の落とし先: 同じプロジェクトのチャットを落とすと、そのタスクにつなぐ（ほかのタスクのものは確かめてつなぎ替える）。
 * タスクなしへ落とすと外す（確かめない）。扱いはボードのタスクのレーンと同じ chatList の useTaskTargets（サイドバーの受け手の落とし先）
 */
function TaskDropFrame({ bucket, children }: { bucket: Bucket; children: ReactNode }) {
  const drop = useTaskTargets<SidebarDropTypes>("taskBucket");
  const target = taskDropTargetOf(bucket);
  return (
    <div className={cx("sidebar-task-drop", drop.classFor(bucket.key))} {...(target && drop.propsFor(bucket.key, target))}>
      {children}
    </div>
  );
}

/**
 * サイドバーの「タスク別」の見出し（タスク = 番号・名前・状態のバッジ・完了待ちの印 / タスクなし。新しいチャットは置かない）の見た目の表
 * （空の「タスクなし」をドラッグの間だけ出すのは行の表の view）
 */
export function taskHeads({ projectId, count, closedCounts, headMenu }: TaskHeadsInput): Pick<HeadTable, "task" | "untasked"> {
  const spec = (bucket: Bucket, fold: Fold, label: ReactNode, lead?: ReactNode): HeadLook => ({
    head: { look: FOLD_SECTION, title: bucket.title, label, count: count(bucket), actions: closedCounts(bucket, fold), onContextMenu: headMenu(bucket, lead) },
    frame: (section) => <TaskDropFrame bucket={bucket}>{section}</TaskDropFrame>,
    childrenClass: "custom-group-grouped",
  });
  return {
    task: (bucket, fold) => {
      const task = bucket.task!;
      const label = (
        <>
          <ClipboardList size={13} aria-hidden />
          <span className="status-group-label">{bucket.label}</span>
          <TaskStateBadge state={task.state} />
          <TaskWaitMark task={task} look="icon" />
        </>
      );
      // 右クリックのいちばん上は、ツールパネルのタスクでその 1 件を開く
      const openItem = (
        <MenuItem key="open" onSelect={() => openTarget({ kind: "task", projectId, number: task.number })}>
          <ClipboardList size={14} /> タスクを開く
        </MenuItem>
      );
      return spec(bucket, fold, label, openItem);
    },
    untasked: (bucket, fold) => spec(bucket, fold, <span className="status-group-label">{bucket.label}</span>),
  };
}
