// palette の AI のツール（search_kickoff・open_tool_view・open_settings）に chat が渡す、頼んだチャットの所と画面への頼み方
// （palette は chat より下の機能なので、chat が登録する）。頼みはほかの開くツールと同じく、頼んだチャットの家系を添えて open_view で流す
import type { PaletteChats } from "@/features/palette/core/index";
import type { BusEvent } from "@shared/foundation/contract";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { lineageOf } from "@/features/chat/core/family";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import { workdirOf } from "@/features/chat/core/workdir";
import { toolChat } from "./context";

export function paletteChats(store: Pick<ChatStoreDeps, "chats" | "projects">, publish: (event: BusEvent) => void): PaletteChats<Project> {
  // 呼ぶたびに引き直す（作業場所を移した・プロジェクトを消したあとも、いまの所で答える）。プロジェクトはここで確かめて所に入れ、画面の中の 1 件の持ち主は引き直さない
  const chatOf = (chatId: number) => {
    const self = toolChat(store.chats, chatId).self();
    const project = store.projects.get(self.project_id);
    if (!project) throw new Error("このチャットのプロジェクトが見つかりません");
    return { self, project };
  };
  return {
    place(chatId) {
      const { self, project } = chatOf(chatId);
      return { project, projectId: project.id, worktree: self.worktree_path, workdir: workdirOf(self, project), common: isCommonProject(project) };
    },
    open(chatId, request) {
      const { self } = chatOf(chatId);
      publish({ type: "open_view", request: { ...request, lineage: lineageOf(store.chats, self) } });
    },
  };
}
