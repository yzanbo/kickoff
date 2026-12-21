import { useCallback, useRef } from "react";
import { openPopout } from "@/foundation/ui/navigation/popout";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { useNarrowLayout } from "@/foundation/ui/kit/layout/useMediaQuery";
import { commandHandler, useCommandHandler } from "@/foundation/ui/commands";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/projects/ui/storage";
import type { ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";
import { panelKey, setPanelOpen, togglePanel, usePanelOpen } from "@/features/panel/ui";
import { shownToolPanelPosition, toolPanelAxis, toolPanelResizeEdge } from "./toolPanelLayoutModel";

export type ToolPanelController = ReturnType<typeof useToolPanel>;

/** ⌥⌘B のコマンド（projects.toggleToolPanel）が呼ぶ開閉（App の useToolPanel が置く。プロジェクトがあるときだけ） */
export const toolPanelToggles = commandHandler();

/** 置く辺ごとに覚える大きさ（左右は幅・上下は高さ。右は前からある幅の設定のまま） */
const SIZE_SETTINGS = {
  right: storage.settings.projectChatWidth,
  left: storage.settings.toolPanelLeftWidth,
  top: storage.settings.toolPanelTopHeight,
  bottom: storage.settings.toolPanelBottomHeight,
} as const;

/** 置く位置の設定と、いま出す位置（狭いウィンドウでは左右を下に出す。ツールパネルの別ウィンドウの中 inWindow は狭くても移さない） */
export function useToolPanelPosition({ inWindow = false }: { inWindow?: boolean } = {}) {
  const [position, setPosition] = useSetting(storage.settings.toolPanelPosition);
  const narrow = useNarrowLayout();
  const shown: ToolPanelPosition = shownToolPanelPosition(position, narrow && !inWindow);
  return { position, shown, setPosition };
}

/**
 * ツールパネル（どのタブでも開ける）の殻: 開閉・大きさ・置く辺・⌥⌘B。App が持つ。
 * 中身はブラウザのタブ（ToolPanel の中の usePanel）と、ツールバーで選ぶプロジェクトの画面。
 * 開いているか・ブラウザのタブはプロジェクトごと（localStorage）、大きさと置く辺はアプリ全体で覚える。
 * 全プロジェクトの画面では、App がサイドバーで最後に選んでいたプロジェクト（もうなければ先頭）を渡す。
 * projectId がない（プロジェクトが 1 つもない）ときは出さない。inWindow: ツールパネルを別ウィンドウへ移している間
 */
export function useToolPanel(projectId: number | undefined, { inWindow = false }: { inWindow?: boolean } = {}) {
  // 欄の名前は "side" のまま（開いているか・ブラウザのタブの保存のキーに入るため。browser の browserSurfaces.ts）
  const key = projectId === undefined ? undefined : panelKey("side", projectId);
  // 別ウィンドウへ移している間は、開いているものとして見せる（開閉の操作はそのウィンドウを前に出す）
  const open = usePanelOpen(key) || inWindow;
  const { shown } = useToolPanelPosition();
  const axis = toolPanelAxis(shown);
  // 大きさ（チャットパネルとの境目のつまみのドラッグ。左右はツールバーと真ん中の画面の 360px（ToolPanel.css の --main-min-w とツールバーの幅）、上下はチャットに 160px は残す）
  const size = useDragSize({
    setting: SIZE_SETTINGS[shown],
    axis,
    edge: toolPanelResizeEdge(shown),
    min: axis === "x" ? 320 : 120,
    keep: axis === "x" ? 360 : 160,
    write: "--tool-panel-size",
  });
  // 広げる（左右なら左のサイドバーの右からウィンドウの右端まで、上下ならチャットパネルの高さいっぱい。チャットを覆う）
  const [maximized, setMaximized] = useSetting(storage.settings.projectChatMaximized);
  const currentViewButtonRef = useRef<HTMLButtonElement>(null);

  /** 開閉（タブがなくても、開くだけ） */
  const toggle = () => {
    if (inWindow) return openToolPanelWindow();
    if (key) togglePanel(key);
  };
  const close = useCallback(() => {
    if (!key) return;
    // 閉じるボタンが inert になる前に、同じ画面を開けるボタンへピントを移す。
    currentViewButtonRef.current?.focus();
    setPanelOpen(key, false);
  }, [key]);

  useCommandHandler(toolPanelToggles, toggle, projectId !== undefined);

  return { projectId, open, toggle, close, currentViewButtonRef, size, inWindow, maximized, setMaximized, shown };
}

/**
 * ツールパネルの別ウィンドウを開く（もう開いていれば前に出す。欄の状態は、開いた別ウィンドウにメインのウィンドウが渡す。sidebar の popoutHosts.ts）。
 * 別ウィンドウの種類は "side" のまま（メインプロセスの POPOUT_KINDS と URL の /popout/side が同じ名前で受けるため）
 */
export const openToolPanelWindow = (): void => void openPopout({ kind: "side" }, "ツールパネル");
