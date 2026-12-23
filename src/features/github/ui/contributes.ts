// github が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { keyItems } from "@/foundation/ui/commands";
import { projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";
import { messageActions, type MessageMenuContext } from "@/features/conversation/ui";
import { openTargets } from "@/foundation/ui/navigation/open";
import { lazyPart } from "@/foundation/ui/points";
import { ciRunTarget, githubItemTarget } from "./openTargets";
import { allViewContributions, toolViewContributions } from "@/features/projects/ui";
import { ciView, githubView } from "./projectViews";
import { allGitHubView } from "./allGitHub/allGitHubView";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { githubSettingsItems, githubSettingsSection } from "./settings/settingsSections";
import { appHosts } from "@/foundation/ui/shell/points";
import { workplaceDecor } from "@/foundation/ui/workplace/workplaceDecor";
import { githubHosts, prNoticeDecor } from "./appHosts";
import { branchMenuItems, projectGitHubSources } from "@/features/git/ui";
import { worktreePullRequests } from "@/features/worktrees/ui";
import { githubApi } from "./api/github";
import { createPullRequestAsking } from "./createPullRequest";
import { pushPrItem } from "./pushPrItem";
import { viewDescribers } from "@/foundation/ui/shell/viewDescribers";
import { githubDescriber } from "./viewDescriber";
import { allGitHubUserView } from "./allGitHub/allGitHubUserView";
import { describeTab, userViewAllViews, userViewTabs } from "@/features/userView/ui";
import { panelTabs } from "@/features/panel/ui";
import { ciRunTabKind, githubItemTabKind } from "./tabKinds";
import { githubKeys } from "./keys";
import { paletteSources } from "@/features/palette/ui";
import { ciRunAiItem, githubItemAiItem, githubPaletteSources } from "./paletteSources";
import { aiToolViewItems } from "@/features/chat/ui";

export const contributes = [
  // 消したプロジェクトのコメント・issue の書きかけを片付ける
  appHosts.item(projectDraftCleanup("github.draftCleanup", [storage.settings.commentDraft, storage.settings.newIssueTitle, storage.settings.newIssueBody])),
  openTargets.item(githubItemTarget),
  openTargets.item(ciRunTarget),
  // 一覧なしで 1 件ずつ並べるタブ（タスク関連ウィンドウ）と、AI の get_user_view に返すその説明
  panelTabs.item(githubItemTabKind),
  panelTabs.item(ciRunTabKind),
  userViewTabs.item(describeTab("githubItem", (t) => ({ kind: "github", item: { kind: t.itemKind, number: t.number }, project_id: t.projectId }))),
  userViewTabs.item(describeTab("ciRun", (t) => ({ kind: "page", label: "CI の実行", project_id: t.projectId }))),
  ...toolViewContributions(githubView),
  ...toolViewContributions(ciView),
  // 左のサイドバーの「全 GitHub」（真ん中の画面・URL #/github・⌘K の「全 GitHub を開く」）
  ...allViewContributions(allGitHubView),
  // プロジェクトの設定の「GitHub」の節と、節が自分で描く項目
  settingsSections.item(githubSettingsSection),
  ...githubSettingsItems.map((i) => settingsItems.item(i)),
  // 発言の右クリックの「issue にする」（ノートの項目の下）
  messageActions.item({ kind: "menu", id: "github.issue", order: 20, Items: lazyPart<MessageMenuContext>(() => import("./IssueFromTextItem").then((m) => ({ default: m.IssueFromMessageItem }))) }),
  // アプリの根に置く物と、作業場所の飾り（ワークツリーの PR の知らせ）
  ...githubHosts.map((h) => appHosts.item(h)),
  workplaceDecor.item(prNoticeDecor),
  // 履歴の手元のブランチの右クリックの「プッシュして PR を作る」
  branchMenuItems.item(pushPrItem),
  // 履歴のコミットの「GitHub で開く」の連携先と、ワークツリーの行の PR（読む・作る）
  projectGitHubSources.item({ projectGitHub: githubApi.projectGitHub }),
  worktreePullRequests.item({ get: githubApi.pullRequest, create: (target) => createPullRequestAsking(target) }),
  // AI の get_user_view に返す、開いている issue・PR
  viewDescribers.item(githubDescriber),
  // AI の get_user_view に返す、全 GitHub で見ている種類と右に開いているもの
  userViewAllViews.item(allGitHubUserView),
  // その場所だけで効くキー（Markdown の欄で送る・検索の欄・ワークツリーの PR の印）
  ...keyItems(githubKeys),
  // ⌘K の PR・Issue・CI の実行（画面の中の仲間・初めは OFF）
  ...githubPaletteSources.map((s) => paletteSources.item(s)),
  // AI の open_tool_view で開く issue・PR・CI の実行（選んで画面を開き、最近開いたものに AI が開いたと載せる）
  aiToolViewItems.item(githubItemAiItem),
  aiToolViewItems.item(ciRunAiItem),
];
