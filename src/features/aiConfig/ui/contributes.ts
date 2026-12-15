// aiConfig が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { aiToolViewItems, defineAiToolViewItem } from "@/features/chat/ui";
import { openToolView, openViewFromPalette, toolViewContributions, viewRecentRef } from "@/features/projects/ui";
import { trustFileOpener } from "@/features/projectTrust/ui";
import { closeAppDialog } from "@/foundation/ui/shell/points";
import { viewDescribers } from "@/foundation/ui/shell/viewDescribers";
import { aiConfigFileRequest } from "./aiConfigRequest";
import { aiConfigView } from "./projectViews";
import { aiConfigDescriber } from "./viewDescriber";

/** AI のツール open_ai_config で開くファイル（ツールパネルの「AI の設定」タブで開き、最近開いたものへ画面として載せる） */
const aiConfigFileAiItem = defineAiToolViewItem({
  kind: "ai_config_file",
  open: (item, at) => openViewFromPalette(at.projectId, aiConfigView.id, aiConfigFileRequest(item.path, at.worktree, item.line)),
  recent: (_item, at) => viewRecentRef(at.projectId, aiConfigView.id),
});

export const contributes = [
  ...toolViewContributions(aiConfigView),
  aiToolViewItems.item(aiConfigFileAiItem),
  viewDescribers.item(aiConfigDescriber),
  // 0076 信頼の確かめ・設定の「信頼」のファイル名を押すと「AI の設定」タブで開く（設定のダイアログからなら閉じる）
  trustFileOpener.item({
    open: ({ projectId, worktree, file, fromDialog }) => {
      if (fromDialog) closeAppDialog("projectSettings");
      openToolView(projectId, aiConfigView.id, aiConfigFileRequest(file, worktree), { focus: true });
    },
  }),
];
