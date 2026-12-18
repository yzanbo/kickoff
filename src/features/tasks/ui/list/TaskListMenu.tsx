import { taskTitle } from "@shared/chat/chatTask";
import { candidatesInFolder } from "@/features/tasks/ui/boardModel";
import type { CandidateItem, PendingFolder, TaskSummary } from "@shared/tasks/types";
import { MenuSub } from "@/foundation/ui/kit/MenuFlyout";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { openTaskChat } from "@/features/tasks/ui/chatLinkActions";
import { deleteTask, moveTaskState, setCandidateState, trashCandidateItem } from "@/features/tasks/ui/taskActions";
import { stateActionsOf } from "@/features/tasks/ui/taskStateModel";
import { addCandidateFolder, renameCandidateFolder, trashCandidateFolder } from "./candidateFolderActions";
import { importLabelOf } from "./pendingModel";
import type { ListMenuTarget, TaskListState } from "./useTaskList";

/** タスクの行の右クリック: 開く・新しいチャット（このタスクにつながる。1 件の画面の「＋」と同じ）・状態を移す・消す */
function TaskItems({ s, task }: { s: TaskListState; task: TaskSummary }) {
  const { projectId } = s;
  return menuGroups([
    [
      <MenuItem key="open" onSelect={() => s.openTask(task.number)}>
        開く
      </MenuItem>,
      <MenuItem key="chat" onSelect={() => openTaskChat(projectId, task)}>
        新しいチャット
      </MenuItem>,
      <MenuSub key="state" label="状態を移す" menuLabel="状態を移す">
        {stateActionsOf(task).map((action) => (
          <MenuItem key={action.to} disabled={action.disabled !== null} title={action.disabled ?? undefined} onSelect={() => void moveTaskState(projectId, task, action, action.via ?? "menu")}>
            {action.label}
          </MenuItem>
        ))}
      </MenuSub>,
    ],
    [
      <MenuItem key="delete" danger onSelect={() => void deleteTask(projectId, task)}>
        消す…
      </MenuItem>,
    ],
  ]);
}

/** タスク候補の右クリック: 開く・タスク化する・完了にする・取消にする（完了・取消ならタスク候補に戻す）・ゴミ箱に入れる */
function CandidateItems({ s, item }: { s: TaskListState; item: CandidateItem }) {
  const { projectId } = s;
  const open = item.state === "open";
  return menuGroups([
    [
      <MenuItem key="open" onSelect={() => s.openCandidate(item)}>
        開く
      </MenuItem>,
    ],
    open
      ? [
          <MenuItem key="task" onSelect={() => void s.makeTask(item)}>
            タスク化する
          </MenuItem>,
          <MenuItem key="done" onSelect={() => void setCandidateState(projectId, item, "done")}>
            完了にする
          </MenuItem>,
          <MenuItem key="cancel" onSelect={() => void setCandidateState(projectId, item, "cancelled")}>
            取消にする…
          </MenuItem>,
        ]
      : [
          <MenuItem key="restore" onSelect={() => void setCandidateState(projectId, item, "open")}>
            タスク候補に戻す
          </MenuItem>,
        ],
    [
      <MenuItem key="trash" danger onSelect={() => void trashCandidateItem(projectId, item)}>
        ゴミ箱に入れる…
      </MenuItem>,
    ],
  ]);
}

/** 取り込み待ちの行の右クリック: 取り込む（同じ番号のタスクがあれば押せない）・フォルダをゴミ箱に入れる（同じ番号のフォルダを片付けるときなど） */
function PendingItems({ s, folder }: { s: TaskListState; folder: PendingFolder }) {
  return menuGroups([
    [
      <MenuItem key="import" disabled={folder.duplicate} title={folder.duplicate ? "同じ番号のタスクがあるので取り込めません" : undefined} onSelect={() => void s.importFolder(folder)}>
        {importLabelOf(folder)}
      </MenuItem>,
    ],
    [
      <MenuItem key="trash" danger onSelect={() => void s.trashPending(folder)}>
        ゴミ箱に入れる…
      </MenuItem>,
    ],
  ]);
}

/** 「タスク候補」の大見出しの行の右クリック: 直下にタスク候補を入れる・フォルダを作る */
function CandidatesItems({ s }: { s: TaskListState }) {
  return menuGroups([
    [
      <MenuItem key="add" onSelect={() => void s.add(null)}>
        タスク候補を入れる
      </MenuItem>,
      <MenuItem key="folder" onSelect={() => void addCandidateFolder(s.projectId, null)}>
        フォルダを作る…
      </MenuItem>,
    ],
  ]);
}

/** タスク候補の中のフォルダの行の右クリック: ここにタスク候補を入れる・中にフォルダを作る・名前を変える・フォルダを消す（中の候補ごとゴミ箱へ） */
function FolderItems({ s, heading }: { s: TaskListState; heading: string }) {
  const { projectId } = s;
  return menuGroups([
    [
      <MenuItem key="add" onSelect={() => void s.add(heading)}>
        ここにタスク候補を入れる
      </MenuItem>,
      <MenuItem key="folder" onSelect={() => void addCandidateFolder(projectId, heading)}>
        中にフォルダを作る…
      </MenuItem>,
      <MenuItem key="rename" onSelect={() => void renameCandidateFolder(projectId, heading)}>
        名前を変える…
      </MenuItem>,
    ],
    [
      <MenuItem key="trash" danger onSelect={() => void trashCandidateFolder(projectId, heading, s.board.data ? candidatesInFolder(s.board.data, heading) : 0)}>
        フォルダを消す…
      </MenuItem>,
    ],
  ]);
}

/** メニューの読み上げの名前 */
function menuLabelOf(target: ListMenuTarget): string {
  switch (target.kind) {
    case "task":
      return `タスク「${taskTitle(target.task)}」`;
    case "candidate":
      return `候補「${target.item.name}」`;
    case "pending":
      return `取り込み待ち「${target.folder.folder}」`;
    case "candidates":
      return "タスク候補";
    case "folder":
      return `フォルダ「${target.heading}」`;
  }
}

/** 一覧の行の右クリックのメニュー */
export function TaskListMenu({ s }: { s: TaskListState }) {
  const { menu } = s.menu;
  if (!menu) return null;
  const target = menu.value;
  return (
    <PopupMenu at={menu.at} label={menuLabelOf(target)} onClose={s.menu.close}>
      {target.kind === "task" && <TaskItems s={s} task={target.task} />}
      {target.kind === "candidate" && <CandidateItems s={s} item={target.item} />}
      {target.kind === "pending" && <PendingItems s={s} folder={target.folder} />}
      {target.kind === "candidates" && <CandidatesItems s={s} />}
      {target.kind === "folder" && <FolderItems s={s} heading={target.heading} />}
    </PopupMenu>
  );
}
