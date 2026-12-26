// 定型文の機能のコアの入口（ほかの機能はここだけを読む）
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { ProjectsApi } from "@/features/projects/core/index";
import { snippetRoutes } from "./routes";
import { createSnippetStore, type SnippetStore } from "./db/snippets";
import { snippetGroupRemoval } from "./groupRemoval";
import { snippetToolGroup } from "./tools";
import type { Chat } from "@shared/chat/types";
import type { BusEvent } from "@shared/foundation/contract";

/** 定型文のルートと AI のツール add_snippet（呼んだチャットは chat の店から引く。chat はあとに作るので、呼ばれたときに引く関数を組み立てが渡す） */
export function createSnippets(k: Kernel, deps: { projects: Pick<ProjectsApi, "require" | "store" | "groups" | "addGroupRemoval">; chatOf: (chatId: number) => Chat | undefined }): CoreFeature<{ store: SnippetStore }> {
  const publish = (event: BusEvent) => k.bus.publish(event);
  const store = createSnippetStore(k.db, publish, deps.projects.store.trashedIds);
  deps.projects.addGroupRemoval(snippetGroupRemoval(store));
  return {
    name: "snippets",
    api: { store },
    routes: [snippetRoutes({ snippets: store, projects: deps.projects })],
    aiTools: [snippetToolGroup({ chatOf: deps.chatOf, projects: () => deps.projects.store.list(), projectGroups: () => deps.projects.groups.layout().groups, publish })],
  };
}

// フォルダの引っ越し（features/folderMove）だけが使う。引っ越しのプログラムと一緒に消す
export { rewriteSnippetTexts } from "./folderMove";
