// aiConfig が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { aiToolViewItems, defineAiToolViewItem } from "@/features/chat/ui";
import { openViewFromPalette, toolViewContributions, viewRecentRef } from "@/features/projects/ui";
import { aiConfigFileRequest } from "./aiConfigRequest";
import { aiConfigView } from "./projectViews";

/** AI のツール open_ai_config で開くファイル（ツールパネルの「AI の設定」タブで開き、最近開いたものへ画面として載せる） */
const aiConfigFileAiItem = defineAiToolViewItem({
  kind: "ai_config_file",
  open: (item, at) => openViewFromPalette(at.projectId, aiConfigView.id, aiConfigFileRequest(item.path, at.worktree, item.line)),
  recent: (_item, at) => viewRecentRef(at.projectId, aiConfigView.id),
});

export const contributes = [
  ...toolViewContributions(aiConfigView),
  aiToolViewItems.item(aiConfigFileAiItem),
];
