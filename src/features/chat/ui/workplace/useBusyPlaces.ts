import type { Chat } from "@shared/chat/types";
import { chatTitle } from "@/features/chat/ui/chatTitle";
import { storage } from "@/features/chat/ui/storage";
import { useChats } from "@/features/chat/ui/store/knownChats";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import type { BusyWorkplaceAction } from "./busyWorkplace";

/** 作業場所 path（null = 本体）で作業中の、ほかのチャット（except は数えない）の名前（「A」・「B」） */
export function busyNamesAt(chats: readonly Pick<Chat, "id" | "title" | "worktree_path" | "status">[], path: string | null, except?: number): string[] {
  return chats.filter((c) => c.id !== except && c.worktree_path === path && c.status === "running").map((c) => `「${chatTitle(c.title)}」`);
}

export interface BusyPlaces {
  /** ほかのチャットが作業中の場所で始めるときの扱い（設定の「チャット」） */
  action: BusyWorkplaceAction;
  namesAt(path: string | null, except?: number): string[];
}

/** 作業場所を選ぶ欄に、そこで作業中のほかのチャットを出すときに使う（聞くダイアログは checkBusyWorkplace） */
export function useBusyPlaces(projectId: number): BusyPlaces {
  const { chats } = useChats({ projectId });
  const [action] = useSetting(storage.settings.busyWorkplaceAction);
  return { action, namesAt: (path, except) => busyNamesAt(chats, path, except) };
}
