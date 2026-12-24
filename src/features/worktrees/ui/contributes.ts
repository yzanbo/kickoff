// worktrees が拡張点に出すもの（app/renderer/registry.ts が入れる）: ワークツリーを読む・作る関数・ステータスバーのブランチ・作業場所の飾り（ワークツリーの実行環境・ワークツリーの行・作る / 消す）・ゴミ箱の消したワークツリーの行・
// 後片付けの知らせの受け手・左のサイドバーの「全変更」
import { appHosts, statusBarItems } from "@/foundation/ui/shell/points";
import { workplaceDecor } from "@/foundation/ui/workplace/workplaceDecor";
import { worktreeSources } from "@/foundation/ui/workplace/worktreesStore";
import { worktreesApi } from "./api/worktrees";
import { branchStatusBarItem } from "./statusBarItems";
import { worktreesDecor } from "./workplaceDecor";
import { trashKinds } from "@/features/trash/ui";
import { branchTrashKind, worktreeTrashKind } from "./trashKind";
import { allViewContributions } from "@/features/projects/ui";
import { allChangesView } from "./allChanges/allChangesView";
import { allChangesUserView } from "./allChanges/allChangesUserView";
import { userViewAllViews } from "@/features/userView/ui";
import { worktreeCleanupHost } from "./cleanupNotices";

const source = {
  list: worktreesApi.gitWorktrees,
  add: worktreesApi.addWorktree,
  bases: worktreesApi.worktreeBases,
  suggestBranches: (projectId: number, summary: string) => worktreesApi.suggestBranches(projectId, summary).then((r) => r.branches),
};

export const contributes = [
  worktreeSources.item(source),
  statusBarItems.item(branchStatusBarItem),
  workplaceDecor.item(worktreesDecor),
  trashKinds.item(worktreeTrashKind),
  trashKinds.item(branchTrashKind),
  // 後片付けのトースト・失敗と前の終了の「できなかった」のダイアログ（どのウィンドウにも置き、出すウィンドウは知らせの window_id で決める）
  appHosts.item(worktreeCleanupHost),
  // 左のサイドバーの「全変更」（真ん中の画面・URL #/changes・⌘K の「全変更を開く」。既定は隠す）
  ...allViewContributions(allChangesView),
  // AI の get_user_view に返す、全変更で右に開いている作業場所
  userViewAllViews.item(allChangesUserView),
];
