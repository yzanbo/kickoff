import { chatName } from "@shared/chat/types";
import type { ProjectsApi } from "@/features/projects/core/index";
import { descendantsOf } from "./family";
import type { ChatRunner } from "./run/runner";
import type { ChatStoreDeps } from "./stores";

/** プロジェクトの API に、チャットの分を登録する（作業中・作業場所の片付け中か・作業場所を移す予約があるか・まとめて作業中に数える形・ゴミ箱に入れたら作業中の状態を捨てる。本体のフォルダを変えたら作業場所を移すのは workplaceMove） */
export function registerProjectHooks(projects: ProjectsApi, store: Pick<ChatStoreDeps, "chats">, runner: ChatRunner): void {
  const chatIds = (projectId: number) => store.chats.list({ projectId, includeArchived: true }).map((chat) => chat.id);
  projects.provideChatHold((projectId, fn) => runner.withIdleChats(chatIds(projectId), "move_workplace", "移動", fn, { check: false }));
  projects.addOccupiedCheck((projectId) => {
    const reasons = chatIds(projectId).map((id) => runner.occupiedBy(id));
    return reasons.find((reason) => reason === "busy") ?? reasons.find((reason) => reason !== null) ?? null;
  });
  projects.addChatLock((projectId) => {
    const reserved = chatIds(projectId).find((id) => runner.reservationOf(id) !== null);
    const chat = reserved === undefined ? undefined : store.chats.get(reserved);
    return chat ? `チャット「${chatName(chat, "ui")}」に、作業場所を移す予約がある` : null;
  });
  // プロジェクトをゴミ箱に入れたら、中のチャット（アーカイブ・子孫も）を同じ行で入れる（戻すと一緒に、固定も戻る）
  projects.onTrashed((project, trashId, at) => {
    const chats = store.chats.list({ projectId: project.id, includeArchived: true });
    const ids = [...new Set(chats.flatMap((chat) => [chat.id, ...descendantsOf(store.chats, chat.id).map((c) => c.id)]))];
    store.chats.trash(ids, trashId, { at, keepPinned: true });
    for (const id of ids) runner.forget(id);
  });
}
