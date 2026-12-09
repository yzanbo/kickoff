import type { PaletteItem } from "@/features/palette/ui";
import { chatSearchText } from "@shared/chat/chatLabel";
import { busyWithUnread } from "@shared/chat/state";
import { ChatLabel, StatusSlot, useChats, useChatStates } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import { PaletteChatChips, PaletteProjectMark } from "./PaletteChatParts";


export function useChatItems(enabled: boolean): readonly PaletteItem[] {
  const { chats } = useChats();
  const { stateOf } = useChatStates();
  const { projectName } = useProjects();
  if (!enabled) return NONE;
  // タスクのチャットは番号と状態のバッジを添え、番号でも探せる（「0063」「63」）
  return chats.map((r) => {
    return {
      key: `r-${r.id}`,
      label: <ChatLabel chat={r} />,
      text: chatSearchText(r),
      hint: projectName(r.project_id),
      hintMark: <PaletteProjectMark projectId={r.project_id} />,
      chips: <PaletteChatChips chat={r} />,
      icon: <StatusSlot state={stateOf(r)} unread={busyWithUnread(r, stateOf(r))} />,
      route: { name: "chat", projectId: r.project_id, chatId: r.id },
    };
  });
}

const NONE: readonly PaletteItem[] = [];
