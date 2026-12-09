import { ClipboardList } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { TaskStateBadge } from "@/features/chat/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { chatDropLookup, dropChatsOnTask, planTaskDrop, useChatDropTarget, type BucketTask, type ChatBucket, type HeadSpec, type HeadTable } from "@/features/chatList/ui";
import { AFTER_PINNED, FOLD_SECTION } from "./foldLooks";

type Bucket = ChatBucket<PlacedDraft>;
type Fold = { open: boolean; toggle: () => void };

/** タスク別の見出しに要るもの（ほかの見出しと同じ数え方・閉じた見出しの数・右クリック。workspaceHeads から渡す） */
export interface TaskHeadsInput {
  projectId: number;
  count: (bucket: Bucket) => number;
  closedCounts: (bucket: Bucket, fold: Fold) => ReactNode;
  headMenu: (bucket: Bucket, lead?: ReactNode) => (e: MouseEvent) => void;
  /** チャットをドラッグしているか（空の「タスクなし」は、外す落とし先としてドラッグの間だけ出す） */
  dragging: boolean;
}

/**
 * タスク・タスクなしのまとまり全体の落とし先: 同じプロジェクトのチャットを落とすと、そのタスクにつなぐ（ほかのタスクのものは確かめてつなぎ替える）。
 * タスクなしへ落とすと外す（確かめない）。扱いは chatList の planTaskDrop、落としたあとは tasks（dropChatsOnTask）
 */
function TaskDropFrame({ projectId, task, children }: { projectId: number; task: BucketTask | null; children: ReactNode }) {
  const drop = useChatDropTarget(
    (chats) => planTaskDrop(chats, { projectId, task }, chatDropLookup),
    (plan) => void dropChatsOnTask(plan, { projectId, task }),
  );
  return (
    <div className={cx("sidebar-task-drop", drop.over && (drop.blocked ? "drop-blocked" : "drop-target"))} {...drop.props}>
      {children}
    </div>
  );
}

/** サイドバーの「タスク別」の見出し（タスク = 番号・名前・状態のバッジ / タスクなし。新しいチャットは置かない）の表 */
export function taskHeads({ projectId, count, closedCounts, headMenu, dragging }: TaskHeadsInput): Pick<HeadTable<PlacedDraft>, "task" | "untasked"> {
  const spec = (bucket: Bucket, fold: Fold, task: BucketTask | null, label: ReactNode, lead?: ReactNode): HeadSpec => ({
    head: { look: FOLD_SECTION, title: bucket.title, label, count: count(bucket), actions: closedCounts(bucket, fold), onContextMenu: headMenu(bucket, lead) },
    frame: (section) => (
      <TaskDropFrame projectId={projectId} task={task}>
        {section}
      </TaskDropFrame>
    ),
    pinnedApart: AFTER_PINNED,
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
        </>
      );
      // 右クリックのいちばん上は、ツールパネルのタスクでその 1 件を開く
      const openItem = (
        <MenuItem key="open" onSelect={() => openTarget({ kind: "task", projectId, number: task.number })}>
          <ClipboardList size={14} /> タスクを開く
        </MenuItem>
      );
      return spec(bucket, fold, task, label, openItem);
    },
    untasked: (bucket, fold) =>
      count(bucket) === 0 && !bucket.archived && !dragging ? null : spec(bucket, fold, null, <span className="status-group-label">{bucket.label}</span>),
  };
}
