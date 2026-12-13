import type { Chat } from "@shared/chat/types";
import { EMPTY_ROWS, type PaletteItem, type PaletteRows } from "@/features/palette/ui";
import { open } from "@/foundation/ui/navigation/open";
import { workplaceOf } from "@/foundation/ui/workplace/workplace";
import { useWorktreesOf } from "@/foundation/ui/workplace/worktreesStore";
import { chatLabelParts, chatSearchText } from "@shared/chat/chatLabel";
import { busyWithUnread } from "@shared/chat/state";
import { ChatLabel, chatRecent, StatusSlot, useChats, useChatStates } from "@/features/chat/ui";
import { groupNameIn, useGroupsOf } from "@/features/groups/ui";
import { useProjects } from "@/features/projects/ui";
import { chatSearchExtras } from "./chatPaletteModel";
import { PaletteChatChips, PaletteProjectMark } from "./PaletteChatParts";

export function useChatItems(enabled: boolean): PaletteRows {
  const { chats } = useChats();
  const { stateOf } = useChatStates();
  const { projectName } = useProjects();
  // ブランチ名・グループ名で当てるために、ワークツリーとグループを読む（探さないときは読まない）。ブランチ名を手がかりにするのは
  // ワークツリーで動くチャットだけ（chatSearchExtras）なので、ワークツリーはそのチャットのあるプロジェクトだけを読む
  const projectIds = enabled ? projectIdsOf(chats) : NO_IDS;
  const worktreesOf = useWorktreesOf(enabled ? projectIdsOf(chats.filter(inWorktree)) : NO_IDS);
  const groupsOf = useGroupsOf(projectIds);
  if (!enabled) return EMPTY_ROWS;
  // タスクのチャットは番号と状態のバッジを添え、番号でも探せる（「0063」「63」）。全体から探すので、番号の前にプロジェクトの名前を付ける（「kickoff 0063」）
  const items = chats.map((r): PaletteItem => {
    const project = projectName(r.project_id);
    // 名前がぴったりなら先頭に出すので、名前そのものを照合の名前にし、番号つきの名前はほかの言い方にする
    const name = chatLabelParts(r, "ui").name;
    const numbered = chatSearchText(r, { project });
    return {
      key: `r-${r.id}`,
      label: <ChatLabel chat={r} project={project} />,
      text: name,
      aliases: numbered === name ? undefined : [numbered],
      recent: chatRecent(r),
      hint: project,
      extras: chatSearchExtras(workplaceOf(r, worktreesOf(r.project_id)), groupNameIn(groupsOf(r.project_id), r.group_id)),
      hintMark: <PaletteProjectMark projectId={r.project_id} />,
      chips: <PaletteChatChips chat={r} />,
      icon: <StatusSlot state={stateOf(r)} unread={busyWithUnread(r, stateOf(r))} />,
      route: { name: "chat", projectId: r.project_id, chatId: r.id },
      // ⌘Enter は別ウィンドウ（行き先は chatPanel の chatWindow。パネルのタブを移したときと同じウィンドウ）
      openInWindow: () => void open({ kind: "chatWindow", projectId: r.project_id, chatId: r.id }),
    };
  });
  return { items };
}

const NO_IDS: readonly number[] = [];

const projectIdsOf = (chats: readonly Chat[]) => [...new Set(chats.map((c) => c.project_id))];

const inWorktree = (chat: Chat) => chat.worktree_path !== null;
