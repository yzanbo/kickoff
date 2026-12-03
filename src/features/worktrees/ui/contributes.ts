// worktrees が拡張点に出すもの（app/renderer/registry.ts が入れる）: ワークツリーを読む・作る口・下の帯のブランチ・作業場所の飾り（ワークツリーの実行環境・帯・作る / 消す）・ゴミ箱の控えの行・
// 後片付けの知らせの受け手・左のサイドバーの「全変更」
import { footerItems } from "@/foundation/ui/shell/points";
import { workplaceDecor } from "@/foundation/ui/workplace/workplaceDecor";
import { worktreeSources } from "@/foundation/ui/workplace/worktreesStore";
import { worktreesApi } from "./api/worktrees";
import { branchFooterItem } from "./footerItems";
import { worktreesDecor } from "./workplaceDecor";
import { trashKinds } from "@/features/trash/ui";
import { worktreeTrashKind } from "./trashKind";
import { allViewContributions } from "@/features/projects/ui";
import { allChangesView } from "./allChanges/allChangesView";
import { allChangesUserView } from "./allChanges/allChangesUserView";
import { userViewAllViews } from "@/features/userView/ui";
import { appHosts } from "@/foundation/ui/shell/points";
import { worktreeCleanupHost } from "./cleanupNotices";

const source = {
  list: worktreesApi.gitWorktrees,
  add: worktreesApi.addWorktree,
  suggestBranches: (projectId: number, summary: string) => worktreesApi.suggestBranches(projectId, summary).then((r) => r.branches),
};

export const contributes = [
  worktreeSources.item(source),
  footerItems.item(branchFooterItem),
  workplaceDecor.item(worktreesDecor),
  trashKinds.item(worktreeTrashKind),
  // 後片付けのトースト・失敗と前の終了の「できなかった」のダイアログ（どの窓にも置き、出す窓は知らせの window_id で決める）
  appHosts.item(worktreeCleanupHost),
  // 左のサイドバーの「全変更」（真ん中の画面・URL #/changes・⌘K の「全変更を開く」。既定は隠す）
  ...allViewContributions(allChangesView),
  // AI の get_user_view に返す、全変更で右に開いている作業場所
  userViewAllViews.item(allChangesUserView),
];
