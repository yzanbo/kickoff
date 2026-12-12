import type { PaletteItem } from "@/features/palette/ui";
import { open } from "@/foundation/ui/navigation/open";
import { chatLabelParts, chatSearchText } from "@shared/chat/chatLabel";
import { busyWithUnread } from "@shared/chat/state";
import { ChatLabel, chatRecent, StatusSlot, useChats, useChatStates } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import { PaletteChatChips, PaletteProjectMark } from "./PaletteChatParts";


export function useChatItems(enabled: boolean): readonly PaletteItem[] {
  const { chats } = useChats();
  const { stateOf } = useChatStates();
  const { projectName } = useProjects();
  if (!enabled) return NONE;
  // タスクのチャットは番号と状態のバッジを添え、番号でも探せる（「0063」「63」）。全体から探すので、番号の前にプロジェクトの名前を付ける（「kickoff 0063」）
  return chats.map((r) => {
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
      hintMark: <PaletteProjectMark projectId={r.project_id} />,
      chips: <PaletteChatChips chat={r} />,
      icon: <StatusSlot state={stateOf(r)} unread={busyWithUnread(r, stateOf(r))} />,
      route: { name: "chat", projectId: r.project_id, chatId: r.id },
      // ⌘Enter は別ウィンドウ（行き先は chatPanel の chatWindow。パネルのタブを移したときと同じウィンドウ）
      openInWindow: () => void open({ kind: "chatWindow", projectId: r.project_id, chatId: r.id }),
    };
  });
}

const NONE: readonly PaletteItem[] = [];
