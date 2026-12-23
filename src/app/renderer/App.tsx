import { useLayoutEffect, useState } from "react";
import { bootMark } from "@/foundation/ui/lib/bootMarks";
import { cx } from "@/foundation/ui/lib/cx";
import { useServerConnection } from "@/foundation/ui/api/serverConnection";
import { parse, RouteContext, routeProjectId, useHashRoute } from "@/foundation/ui/navigation/router";
import { useNavigationHistory } from "@/foundation/ui/navigation/useNavigationHistory";
import { createNavigationHistory } from "@/foundation/ui/navigation/navigationHistory";
import { MaximizedHeader, MaximizedHeaderBar } from "@/foundation/ui/shell/WindowHeaderContent";
import { AppHosts, AppShell } from "@/foundation/ui/shell/AppShell";
import { openAppDialog } from "@/foundation/ui/shell/points";
import { useCommandHandler } from "@/foundation/ui/commands";
import { StatusBar } from "@/app/renderer/shell/statusBar/StatusBar";
import { BottomPanel } from "@/features/terminal/ui/bottom/BottomPanel";
import { useBottomPanel } from "@/features/terminal/ui/bottom/useBottomPanel";
import { terminalTargets } from "@/features/terminal/ui/bottom/terminalTargets";
import { ToolPanel } from "@/features/projects/ui/toolPanel/ToolPanel";
import { ToolPanelChatScope } from "@/features/conversation/ui";
import { unmaximizePanels } from "@/features/panel/ui";
import { useToolPanel } from "@/features/projects/ui/toolPanel/useToolPanel";
import { ToolBar } from "@/features/projects/ui/toolPanel/ToolBar";
import { ProjectPage } from "@/features/projects/ui/page/ProjectPage";
import { AllViewHost, useFallbackProject, useProjectGroups, useProjects, useExistingProject } from "@/features/projects/ui";
import { Sidebar, SidebarOpenButton } from "@/features/sidebar/ui/Sidebar";
import { useSidebar } from "@/features/sidebar/ui/useSidebar";
import { usePopoutHosts } from "@/features/sidebar/ui/popoutHosts";
import { LayoutToggles } from "./LayoutToggles";
import { NavigationButtons } from "./NavigationButtons";
import { historySteps } from "./commands";

/** ドラッグ領域より後ろに置く物（開くボタン・戻る進む・レイアウトの開閉）より前に置く、根の物の order の上限 */
const BEFORE_TOGGLES = 200;

/**
 * メインのウィンドウの画面: 殻（AppShell。根に置く物・全体の副作用・ダイアログは持ち主が appHosts に入れる）と、
 * 配置（サイドバー・プロジェクトの画面 / 「全」の画面・下のパネル・ツールパネル・ツールバー・ステータスバー・レイアウトの開閉）
 */
export function App() {
  // 最初の描き終わり（起動の時刻の記録。いちばん外の部品なので、中の部品の layout effect のあと）
  useLayoutEffect(() => bootMark("firstCommit"), []);
  // URL（ハッシュ）はここで 1 回だけ購読し、部品は useRoute()（RouteContext）で読む
  const [routeHistory] = useState(() => createNavigationHistory(parse(location.hash)));
  const route = useHashRoute((next, replace) => routeHistory.record(next, replace));
  // サーバーとつなぎ、届いた知らせを各画面と店（stores/）に配る（ここで 1 回だけ）
  useServerConnection();
  const { projects } = useProjects();
  const { layout } = useProjectGroups();
  const sidebar = useSidebar();
  // URL のプロジェクト（もうないとわかったものは、ないものとする）
  const projectId = useExistingProject(routeProjectId(route));
  // URL にプロジェクトがない画面（「全」の画面）で使うプロジェクト: サイドバーで最後に選んでいたもの（もうなければ先頭）。
  // ⌘N の新しいチャットの作成先と、ツールパネルの持ち主（全プロジェクトのボードの「新規」も同じ）
  const fallbackProject = useFallbackProject();
  // サイドバー・ツールパネルの別ウィンドウが開いている間、いまの画面とパネルの状態を送る（ツールパネルは状態ごと渡し、このウィンドウでは描かない）
  const { sideHeld } = usePopoutHosts(route);
  // ツールパネル（チャットパネルの設定した辺に置く。全プロジェクトの画面では、サイドバーで選んでいるプロジェクトのもの）
  const toolPanel = useToolPanel(projectId ?? fallbackProject, { inWindow: sideHeld });
  // ツールパネルとツールバーを出す辺（プロジェクトが 1 つもなければ出さない）と、このウィンドウで開いている・広げているか（別ウィンドウへ移している間は描かない）
  const toolPanelSide = toolPanel.projectId !== undefined ? toolPanel.shown : undefined;
  const toolPanelHere = !sideHeld && toolPanel.open;
  const toolPanelMaximized = toolPanelHere && toolPanel.maximized;
  // 下のパネルのターミナル（プロジェクトごと。全プロジェクトの画面ではすべてのプロジェクトのものを出し、開くときにプロジェクトを選ぶ）
  const bottomPanel = useBottomPanel(projectId ?? "all", terminalTargets(projects, layout, projectId));
  // 戻る・進むの行き先が、最大表示したパネルの裏に隠れないようにする
  const navigation = useNavigationHistory(routeHistory, () => {
    if (toolPanelMaximized) toolPanel.setMaximized(false);
    if (bottomPanel.open && bottomPanel.maximized) bottomPanel.toggleMaximized();
  });
  useCommandHandler(historySteps, navigation.step);
  // 真ん中のチャットを見せる頼み。開いているかは見ない（閉じたツールパネルに残る最大表示も解かないと、続けて開いたときに真ん中を隠す）
  useCommandHandler(unmaximizePanels, () => {
    if (!sideHeld && toolPanel.maximized) toolPanel.setMaximized(false);
    bottomPanel.unmaximize();
  });
  // チャット・新しいチャットもプロジェクトの画面の中に出す
  const showsProjectPage = route.name === "project" || route.name === "chat" || route.name === "newChat";

  return (
    <RouteContext.Provider value={route}>
      <AppShell window="main" projectId={projectId}>
      <div {...sidebar.layout}>
        {/*
          見出しの行を共通ヘッダーに移す: パネルを最大表示したとき（元の画面が隠れる）と、ツールバーを上か左に置いたとき（上は見出しの行の下に置くため、
          左は右に置いたときと同じくウィンドウの左から見出しを始めるため。閉じていても移し、開閉で見出しを動かさない）
        */}
        <MaximizedHeader
          active={
            (bottomPanel.available && bottomPanel.open && bottomPanel.maximized) ||
            toolPanelMaximized ||
            toolPanelSide === "top" ||
            toolPanelSide === "left"
          }
        >
        <Sidebar
          sidebar={sidebar}
          onNewChat={() => openAppDialog("newChat")}
          newChatProject={projectId ?? fallbackProject}
          onSearch={() => openAppDialog("commandPalette")}
          onNewProject={() => openAppDialog("newProject", {})}
        />
        {/*
          画面・その下のパネル（ターミナル）・ツールパネル・ツールバーの格子（mainColumn.css）。ツールパネルとツールバーは置く辺（data-tool-panel）を変えても
          同じ要素のまま格子の場所だけを変える（作り直すと、ブラウザのページ・書きかけが消えるため）
        */}
        <div
          className={cx(
            "main-column",
            bottomPanel.open && bottomPanel.maximized && "bottom-maximized",
            toolPanelMaximized && "tool-panel-maximized",
            // 画面の左上がウィンドウの左上のボタンの下にある（サイドバーを閉じていて、左にツールバーを置いていない）: 見出しをボタンの右から始める
            !sidebar.open && toolPanelSide !== "left" && "under-window-buttons",
          )}
          data-tool-panel={toolPanelSide}
        >
        <main className="main">
          {showsProjectPage ? (
            // チャット・新しいチャットはプロジェクトの「チャット」タブで開く（同じ要素のままなので、開いているタブは残る）
            <ProjectPage
              id={route.name === "project" ? route.id : route.projectId}
              tab={route.name === "project" ? route.tab : "chats"}
              focus={route.name === "project" ? undefined : route}
            />
          ) : (
            // 「全」の画面（全プロジェクト・全ノートなど。持ち主が表 allViews に登録する）
            <AllViewHost id={route.id} />
          )}
        </main>
        <BottomPanel bottom={bottomPanel} />
        {!sideHeld && (
          <ToolPanelChatScope viewingChatId={route.name === "chat" && projectId !== undefined ? route.chatId : null} open={toolPanel.open}>
            <ToolPanel panel={toolPanel} />
          </ToolPanelChatScope>
        )}
        {/* ツールバー（ツールパネルを閉じていても・別ウィンドウへ移していても置く） */}
        {toolPanel.projectId !== undefined && toolPanelSide && (
          <ToolBar projectId={toolPanel.projectId} position={toolPanelSide} open={toolPanel.open} held={sideHeld} currentViewButtonRef={toolPanel.currentViewButtonRef} />
        )}
        </div>
        <MaximizedHeaderBar />
        <StatusBar projectId={projectId} />
        <AppHosts window="main" to={BEFORE_TOGGLES} />
        {/* 開くボタンは、Electron のドラッグ領域より優先されるよう画面のいちばん後ろに置く */}
        <SidebarOpenButton sidebar={sidebar} />
        {/* 全体表示した欄のドラッグ領域より後ろに置き、いつでも押せるようにする */}
        <NavigationButtons navigation={navigation} />
        {/* 右上のレイアウトの開閉（ドラッグ領域より優先されるよう、開くボタンと同じく後ろに置く） */}
        <LayoutToggles
          sidebar={{ open: sidebar.open, onToggle: sidebar.toggle }}
          bottom={bottomPanel.available ? { open: bottomPanel.open, onToggle: bottomPanel.toggle } : undefined}
          toolPanel={toolPanelSide ? { open: toolPanel.open, inWindow: toolPanel.inWindow, shown: toolPanelSide, onToggle: toolPanel.toggle } : undefined}
        />
        <AppHosts window="main" from={BEFORE_TOGGLES} />
        </MaximizedHeader>
      </div>
      </AppShell>
    </RouteContext.Provider>
  );
}
