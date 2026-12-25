import { taskTitle } from "@shared/chat/chatTask";
import { candidatesInFolder } from "@/features/tasks/ui/boardModel";
import type { CandidateItem, PendingFolder, TaskSummary } from "@shared/tasks/types";
import { MenuSub } from "@/foundation/ui/kit/MenuFlyout";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { openTaskChat } from "@/features/tasks/ui/chatLinkActions";
import { TaskStateMenuItems } from "@/features/tasks/ui/parts/TaskStateMenuItems";
import { deleteTask, setCandidateState, trashCandidateItem } from "@/features/tasks/ui/taskActions";
import { openTaskWaits } from "@/features/tasks/ui/waits/TaskWaitsDialog";
import { waitsMenuLabel } from "@/features/tasks/ui/waits/waitsDialogModel";
import { trashCandidateFolder } from "./candidateFolderActions";
import { CANDIDATE_ITEM_LABELS } from "./candidateLabels";
import { importLabelOf } from "./pendingModel";
import type { ListMenuTarget, TaskScreenView } from "@/features/tasks/ui/useTaskScreen";

/** タスクの行の右クリック: 開く・新しいチャット（このタスクにつながる。1 件の画面の「＋」と同じ）・状態を移す（完了確認にしたら開く。ロック中は作業中のチャットの知らせだけ）・完了待ち（状態とは別のものなので、移す先には混ぜない）・消す */
function TaskItems({ s, task }: { s: TaskScreenView; task: TaskSummary }) {
  const { projectId } = s;
  const waitsLabel = waitsMenuLabel(task);
  return menuGroups([
    [
      <MenuItem key="open" onSelect={() => s.openTask(task.number)}>
        開く
      </MenuItem>,
      <MenuItem key="chat" onSelect={() => openTaskChat(projectId, task)}>
        新しいチャット
      </MenuItem>,
      <MenuSub key="state" label="状態を移す" menuLabel="状態を移す">
        <TaskStateMenuItems projectId={projectId} task={task} onDoneChecking={() => s.openTask(task.number)} />
      </MenuSub>,
      waitsLabel !== null && (
        <MenuItem key="waits" onSelect={() => openTaskWaits(projectId, task)}>
          {waitsLabel}
        </MenuItem>
      ),
    ],
    [
      <MenuItem key="delete" danger onSelect={() => void deleteTask(projectId, task)}>
        消す…
      </MenuItem>,
    ],
  ]);
}

/** タスク候補の右クリック: 開く・名前を変更（完了・取消でも）・タスク化する・完了にする・取消にする（完了・取消ならタスク候補に戻す）・ゴミ箱に入れる */
function CandidateItems({ s, item }: { s: TaskScreenView; item: CandidateItem }) {
  const { projectId } = s;
  const open = item.state === "open";
  return menuGroups([
    [
      <MenuItem key="open" onSelect={() => s.openCandidate(item)}>
        開く
      </MenuItem>,
      <MenuItem key="rename" onSelect={() => void s.edit.startRename("candidate", item.path)}>
        {CANDIDATE_ITEM_LABELS.rename}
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
        {CANDIDATE_ITEM_LABELS.trash}
      </MenuItem>,
    ],
  ]);
}

/** 取り込み待ちの行の右クリック: 取り込む（同じ番号のタスクがあれば押せない）・フォルダをゴミ箱に入れる（同じ番号のフォルダを片付けるときなど） */
function PendingItems({ s, folder }: { s: TaskScreenView; folder: PendingFolder }) {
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

/** 「タスク候補」のタブ・検索の間の見出しの行・候補の一覧の空いている所の右クリック: 直下に新しいタスク候補・フォルダを作る */
function CandidatesItems({ s }: { s: TaskScreenView }) {
  return menuGroups([
    [
      <MenuItem key="add" onSelect={() => void s.edit.create("candidate", null)}>
        {CANDIDATE_ITEM_LABELS.newCandidate}
      </MenuItem>,
      <MenuItem key="folder" onSelect={() => void s.edit.create("folder", null)}>
        {CANDIDATE_ITEM_LABELS.newFolder}
      </MenuItem>,
    ],
  ]);
}

/** タスク候補の中のフォルダの行（中の「候補はありません」も）の右クリック: 中に新しいタスク候補・フォルダを作る・名前を変更・中の候補ごとゴミ箱に入れる */
function FolderItems({ s, heading }: { s: TaskScreenView; heading: string }) {
  const { projectId } = s;
  return menuGroups([
    [
      <MenuItem key="add" onSelect={() => void s.edit.create("candidate", heading)}>
        {CANDIDATE_ITEM_LABELS.newCandidate}
      </MenuItem>,
      <MenuItem key="folder" onSelect={() => void s.edit.create("folder", heading)}>
        {CANDIDATE_ITEM_LABELS.newFolder}
      </MenuItem>,
    ],
    [
      <MenuItem key="rename" onSelect={() => void s.edit.startRename("folder", heading)}>
        {CANDIDATE_ITEM_LABELS.rename}
      </MenuItem>,
    ],
    [
      <MenuItem key="trash" danger onSelect={() => void trashCandidateFolder(projectId, heading, s.board.data ? candidatesInFolder(s.board.data, heading) : 0)}>
        {CANDIDATE_ITEM_LABELS.trash}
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
export function TaskListMenu({ s }: { s: TaskScreenView }) {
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
