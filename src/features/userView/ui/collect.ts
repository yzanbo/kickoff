// このウィンドウで利用者が見ているもの（AI の get_user_view）を集める:
// 見ているプロジェクト・真ん中のボード（か「全」の画面）・右サイドバーで見ている画面・画面に出ている欄（パネル）のペインごとの前のタブ・チャットの画面の右の欄に開いているもの。
// タブの中身の説明は種類の持ち主が userViewTabs に出す（points.ts。エディタのカーソル・ノートで選んでいる文は viewDetails.ts から読む）
import type { UserView, UserViewPane, UserViewTab } from "@shared/userView/types";
import { knownChat } from "@/features/chat/ui";
import { allPanels, isPanelMounted, kindOf, leavesOf, parsePanelKey, surfaceOf, terminalTitle, type PanelTab } from "@/features/panel/ui";
import type { PopoutRoute } from "@/foundation/ui/navigation/popout";
import { routeProjectId, type Route } from "@/foundation/ui/navigation/router";
import { editorView, projectViewTab, userViewAllViews, userViewPopouts, userViewTabs } from "./points";
import { projectViewOf, resolveAllView, shownSideView } from "@/features/projects/ui";

/** パネルのタブ 1 つの中身（種類の持ち主が userViewTabs に出した説明。なければ種類の名前の画面: プロジェクトの画面と同じ CI・Docker・ゴミ箱・ファイル・検索・履歴） */
function describePanelTab(tab: PanelTab): UserViewTab {
  const describer = userViewTabs.items().find((d) => d.kind === tab.kind);
  if (describer) return describer.describe(tab);
  const kind = kindOf(tab);
  const projectId = kind.projectOf(tab);
  return { kind: "page", label: kind.label(tab), ...(projectId !== undefined ? { project_id: projectId } : {}) };
}

/**
 * プロジェクトの画面のペイン: 真ん中のボード（チャットはパネルのペインで出すので省く）と、右サイドバーで見ている画面（開いているときだけ。
 * ブラウザ・ファイル・ノートの中身はそのタブのペインで出す。DB の説明の置き場所は右サイドバーの side-<プロジェクト>）
 */
function projectPanes(route: Route, panes: UserViewPane[]) {
  const id = routeProjectId(route);
  if (id === null) return;
  if (route.name === "project" && route.tab === "board") panes.push({ area: "プロジェクトの画面", tab: projectViewTab("board", { projectId: id, surface: `project-${id}` }, "ボード") });
  const side = shownSideView(id);
  if (side !== null && side !== "browser") panes.push({ area: "右サイドバー", tab: projectViewTab(side, { projectId: id, surface: `side-${id}` }, projectViewOf(side)?.label ?? side) });
}

/** 「全」の画面（真ん中。どのプロジェクトにも属さない）: 画面の名前と、持ち主が userViewAllViews に出した右に開いているもの（なければ「一覧」） */
function allViewPane(route: Route, panes: UserViewPane[]) {
  if (route.name !== "allView") return;
  const view = resolveAllView(route.id);
  if (!view) return;
  const tab = userViewAllViews.items().find((d) => d.id === view.id)?.describe() ?? { kind: "page", label: "一覧" };
  panes.push({ area: `真ん中の画面（${view.label}）`, tab });
}

/** 画面に出ている欄（閉じた欄・裏のプロジェクトの欄は入れない）のペインごとの前のタブと、右の欄に開いているもの */
function panelPanes(panes: UserViewPane[], side: UserViewTab[]) {
  for (const [key, state] of allPanels()) {
    const at = parsePanelKey(key);
    if (!at || !isPanelMounted(key) || !state.open) continue;
    const leaves = leavesOf(state.layout.root);
    const area = surfaceOf(at.surface)?.label ?? at.surface;
    const byKey = new Map(state.tabs.map((t) => [t.key, t]));
    leaves.forEach((leaf, i) => {
      const tab = leaf.active ? byKey.get(leaf.active) : undefined;
      panes.push({ area: leaves.length > 1 ? `${area}（${i + 1} つ目のペイン）` : area, tab: tab ? describePanelTab(tab) : null });
    });
    if (at.surface === "agents") side.push(...state.tabs.map(describePanelTab));
  }
}

/** メインのウィンドウで見ているもの */
export function collectUserView(route: Route): UserView {
  const panes: UserViewPane[] = [];
  const side: UserViewTab[] = [];
  projectPanes(route, panes);
  allViewPane(route, panes);
  panelPanes(panes, side);
  return { project_id: routeProjectId(route), panes, side };
}

/** 別ウィンドウで見ているもの（ウィンドウの中身と、その中の右の欄） */
export function collectPopoutView(route: PopoutRoute): UserView {
  const chat = "chatId" in route && route.chatId !== undefined ? knownChat(route.chatId) : undefined;
  const projectId = "projectId" in route ? route.projectId : (chat?.project_id ?? null);
  const pid = projectId ?? undefined;
  // 説明を持ち主が出している種類（ノート）は持ち主の説明（AI に見せないノートの名前を伏せるのは持ち主）
  const owned = userViewPopouts.items().find((d) => d.kind === route.kind);
  const tab: UserViewTab = owned
    ? owned.describe(route)
    : route.kind === "chat"
      ? { kind: chat?.parent_chat_id != null ? "child_chat" : "chat", chat_id: route.chatId, title: chat?.title ?? "", project_id: pid }
      : route.kind === "file"
        ? editorView(route.projectId, route.path, route.worktree ?? null, route.line)
        : route.kind === "changes"
          ? { kind: "changes", worktree: route.worktree ?? null, focus: route.focus ?? null, project_id: route.projectId }
          : route.kind === "database"
            ? projectViewTab("db", { projectId: route.projectId, surface: `chat-${route.chatId}` }, "DB")
            : route.kind === "sidebar"
              ? { kind: "page", label: "サイドバー" }
              : route.kind === "side"
                ? { kind: "page", label: "チャット欄" }
                : route.kind === "browser"
                  ? { kind: "browser", url: route.url, title: route.title, ...(route.projectId !== null ? { project_id: route.projectId } : {}) }
                  : route.kind === "terminal"
                    ? { kind: "terminal", label: terminalTitle(route), project_id: route.projectId }
                    : { kind: "subagent", title: "サブエージェント" };
  const panes: UserViewPane[] = [{ area: "別ウィンドウ", tab }];
  const side: UserViewTab[] = [];
  panelPanes(panes, side);
  return { project_id: projectId, panes, side };
}

/** 別ウィンドウで開いているチャット */
export function popoutChatIds(view: UserView, route: PopoutRoute): number[] {
  const ids = new Set<number>("chatId" in route && route.chatId !== undefined ? [route.chatId] : []);
  for (const tab of [...view.panes.map((p) => p.tab), ...view.side]) if (tab && (tab.kind === "chat" || tab.kind === "child_chat")) ids.add(tab.chat_id);
  return [...ids];
}

/** このウィンドウで開いているチャット（AI がどのウィンドウを読むかを決める。見えているペインと右の欄のチャット・子チャット） */
export function chatIdsOf(view: UserView, route: Route): number[] {
  const ids = new Set<number>();
  if (route.name === "chat") ids.add(route.chatId);
  for (const tab of [...view.panes.map((p) => p.tab), ...view.side]) if (tab && (tab.kind === "chat" || tab.kind === "child_chat")) ids.add(tab.chat_id);
  return [...ids];
}
