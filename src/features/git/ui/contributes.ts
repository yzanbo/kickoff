// git が拡張点に出すもの（app/renderer/registry.ts が入れる）: 変更のタブの種類（と AI に返す説明）と、プロジェクトの画面の変更・履歴、ファイルの画面・プロジェクトの設定への Git の実装・書きかけの片付け・ゴミ箱の行（リセットで外れたコミット）・
// その場所だけで効くキー（keys.ts）・⌘K の「コミット」「ブランチ」の節（paletteSources.ts）・AI のツールが開いたコミットを最近開いたものに載せる形（gitPaletteModel.ts）・
// AI の open_tool_view で開くブランチ（paletteSource.tsx）
import { keyItems } from "@/foundation/ui/commands";
import { appHosts } from "@/foundation/ui/shell/points";
import { gitHosts } from "./appHosts";
import { panelTabs } from "@/features/panel/ui";
import { projectGit, toolViewContributions } from "@/features/projects/ui";
import { changesTabKind } from "./changesTabKind";
import { changesView, historyView } from "./projectViews";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { changesPopout } from "./popoutKinds";
import { filesGit } from "@/features/files/ui";
import { gitForFiles } from "./filesGit";
import { gitForProjects } from "./projectGit";
import { describeTab, userViewTabs } from "@/features/userView/ui";
import { trashKinds } from "@/features/trash/ui";
import { resetCommitsTrashKind } from "./trashKind";
import { gitKeys } from "./keys";
import { paletteSources } from "@/features/palette/ui";
import { branchAiItem, branchPaletteSource, commitPaletteSource } from "./paletteSources";
import { aiOpenRecents, aiToolViewItems } from "@/features/chat/ui";
import { aiOpenedCommitRecent } from "./gitPaletteModel";

export const contributes = [
  // 消したプロジェクト・ワークツリーのコミットのメッセージの書きかけを片付ける
  ...gitHosts.map((h) => appHosts.item(h)),
  panelTabs.item(changesTabKind),
  userViewTabs.item(describeTab("changes", (t) => ({ kind: "changes", worktree: t.worktree ?? null, focus: t.focus ?? null, project_id: t.projectId }))),
  ...toolViewContributions(changesView), ...toolViewContributions(historyView), popoutKinds.item(changesPopout), filesGit.item(gitForFiles), projectGit.item(gitForProjects),
  // リセットで外れたコミットのゴミ箱の行
  trashKinds.item(resetCommitsTrashKind),
  ...keyItems(gitKeys),
  paletteSources.item(commitPaletteSource),
  paletteSources.item(branchPaletteSource),
  aiOpenRecents.item({ recent: aiOpenedCommitRecent }),
  aiToolViewItems.item(branchAiItem),
];
