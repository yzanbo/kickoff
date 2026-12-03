import { openPopout } from "@/foundation/ui/navigation/popout";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { commandHandler, useCommandHandler } from "@/foundation/ui/commands";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/projects/ui/storage";
import { panelKey, togglePanel, usePanelOpen } from "@/features/panel/ui";

export type ToolPanelController = ReturnType<typeof useToolPanel>;

/** ⌥⌘B のコマンド（projects.toggleToolPanel）が呼ぶ開閉（App の useToolPanel が置く。プロジェクトがあるときだけ） */
export const toolPanelToggles = commandHandler();

/**
 * ツールパネル（画面の右端。どのタブでも開ける）の殻: 開閉・幅・⌥⌘B。App が持つ。
 * 中身はブラウザのタブ（ToolPanel の中の usePanel）と、ツールバーで選ぶプロジェクトの画面。
 * 開いているか・ブラウザのタブはプロジェクトごと（localStorage）、幅はアプリ全体で覚える。
 * 画面の右端に、下のパネル（ターミナル）より下まで置く（App）。全プロジェクトの画面では、App がサイドバーで最後に選んでいたプロジェクト（もうなければ先頭）を渡す。
 * projectId がない（プロジェクトが 1 つもない）ときは出さない
 */
export function useToolPanel(projectId: number | undefined, { inWindow = false }: { inWindow?: boolean } = {}) {
  // 欄の名前は "side" のまま（開いているか・ブラウザのタブの保存のキーに入るため。browser の browserSurfaces.ts）
  const key = projectId === undefined ? undefined : panelKey("side", projectId);
  // 別ウィンドウへ移している間は、開いているものとして見せる（開閉の操作はそのウィンドウを前に出す）
  const open = usePanelOpen(key) || inWindow;
  // 幅（左端のつまみのドラッグ。真ん中に 480px は残す）
  const width = useDragSize({ setting: storage.settings.projectChatWidth, edge: "start", min: 320, keep: 480, write: "--tool-panel-w" });
  // 横幅いっぱい（左のサイドバーの右から画面の右端まで。真ん中の画面を覆う）
  const [maximized, setMaximized] = useSetting(storage.settings.projectChatMaximized);

  /** 開閉（タブがなくても、開くだけ） */
  const toggle = () => {
    if (inWindow) return openToolPanelWindow();
    if (key) togglePanel(key);
  };

  useCommandHandler(toolPanelToggles, toggle, projectId !== undefined);

  return { projectId, open, toggle, width, inWindow, maximized, setMaximized };
}

/**
 * ツールパネルの別ウィンドウを開く（もう開いていれば前に出す。欄の状態は、開いた別ウィンドウにメインのウィンドウが渡す。sidebar の popoutHosts.ts）。
 * 別ウィンドウの種類は "side" のまま（メインプロセスの POPOUT_KINDS と URL の /popout/side が同じ名前で受けるため）
 */
export const openToolPanelWindow = (): void => void openPopout({ kind: "side" }, "ツールパネル");
