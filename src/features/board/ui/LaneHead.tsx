// レーンの見出しの中身（印と名前・右クリックのメニュー）
import { ClipboardList, Folder, GitBranch } from "lucide-react";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { WORKPLACE_KIND_LABELS } from "@/foundation/ui/workplace/workplace";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import type { Placement } from "@/foundation/ui/lib/floating";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { ProjectMark, ProjectMarkedName, useProjects } from "@/features/projects/ui";
import type { ChatBucket, DraftTarget } from "@/features/chatList/ui";
import { BulkSeenItem, NewChatItem, TaskStateBadge, TaskWaitMark } from "@/features/chat/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";

/**
 * レーンの見出しの印と名前（グループ・プロジェクト・作業場所・タスク。作業場所は見出しをサイドバーと同じ workplaceOf で出し、種類を添える。
 * タスクは番号と名前に状態のバッジと完了待ちの砂時計を添える）
 */
export function LaneTitle({ lane, showProject }: { lane: ChatBucket<PlacedDraft>; showProject: boolean }) {
  const { projectName } = useProjects();
  const { place, task } = lane;
  if (task || lane.kind === "untasked")
    return (
      <>
        <ClipboardList size={14} className="muted" />
        <span className="board-lane-label" title={lane.title}>
          {lane.label}
        </span>
        {task && <TaskStateBadge state={task.state} />}
        <TaskWaitMark task={task} look="icon" />
      </>
    );
  if (place) {
    const kindLabel = WORKPLACE_KIND_LABELS[place.kind];
    // 複数のプロジェクトが並ぶボードでは、どのプロジェクトの作業場所かを添える
    const extra = showProject && lane.projectId !== undefined ? `${projectName(lane.projectId)} ・ ${kindLabel}` : kindLabel;
    return (
      <>
        <GitBranch size={14} className={cx(place.kind === "worktree" && "board-lane-worktree", place.kind === "missing" && "board-lane-gone")} />
        <span className="board-lane-label" title={lane.title}>
          {lane.label}
        </span>
        <span className="board-lane-extra">{extra}</span>
      </>
    );
  }
  if (lane.kind === "project" && lane.project) return <ProjectMarkedName project={lane.project} label={lane.label} nameClassName="board-lane-label" />;
  return (
    <>
      {lane.kind === "project" ? <ProjectMark /> : <Folder size={14} className="muted" />}
      <span className="board-lane-label">{lane.label}</span>
    </>
  );
}

/** タスクのレーンのタスク（右クリックの「タスクを開く」） */
export type LaneTask = { projectId: number; number: number };

/**
 * レーンの見出しの右クリックのメニュー: そのレーンで始める「新しいチャット」（場所が決まるレーンだけ）か、タスクのレーンならツールパネルでそのタスクを開く「タスクを開く」・
 * レーンに並ぶチャットをまとめて既読にする
 */
export function LaneMenu({ at, place, branch, task, chats, onClose }: { at: Placement; place: DraftTarget | null; branch: string | null; task: LaneTask | null; chats: readonly Chat[]; onClose: () => void }) {
  return (
    <PopupMenu at={at} label="レーンの操作" onClose={onClose}>
      {menuGroups([
        [
          task && (
            <MenuItem key="task" onSelect={() => openTarget({ kind: "task", projectId: task.projectId, number: task.number })}>
              <ClipboardList size={14} /> タスクを開く
            </MenuItem>
          ),
          place && (
            <NewChatItem
              key="new"
              place={place}
              branch={branch}
              sameAs=""
              onSelect={() => openTarget({ kind: "newChat", projectId: place.projectId, groupId: place.group, worktree: place.worktree })}
            />
          ),
        ],
        [<BulkSeenItem key="seen" chats={chats} />],
      ])}
    </PopupMenu>
  );
}
