// 欄のキー（閉じるキー panelKeys.close = ./keys.ts。⌘\ で右に分けるのはコマンド panel.splitRight = ./contributes.ts）。
// 入れ子の欄（チャットの中の右の欄）では、ピントのあるいちばん内側の欄だけが受け取る
import { matchKeyOf } from "@/foundation/ui/commands";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { overlayOpen } from "@/foundation/ui/lib/overlays";
import { panelKeys } from "./keys";
import { focusedPanelKey, focusInNestedPanel } from "./panelHost";
import type { PanelFrame } from "./PanelTools";
import { surfaceOf } from "@/features/panel/ui/state/panelStore";
import type { PanelController } from "./usePanel";

/** 閉じるキーで欄を閉じるかを決める画面の様子（呼ぶ側が読んで渡す） */
export interface EscContext {
  /** 欄の決まりの closeOnEsc（いつも開いておく欄・画面そのものの欄は false） */
  rule: boolean | "focused";
  /** この欄の覚える名前 */
  key: string;
  /** ピントのある要素をいちばん内側で含む欄（focusedPanelKey） */
  focusedKey: string | undefined;
  /** ピントがこの欄の中の入れ子の欄にあるか（focusInNestedPanel） */
  nestedFocus: boolean;
  /** ダイアログ・メニューが開いているか（そちらの Esc を先にする） */
  dialogOpen: boolean;
}

/**
 * 閉じるキー（panelKeys.close）で欄を閉じるか: 閉じるキーで閉じる欄だけ。日本語入力の変換中のキー（matchKeyOf が合わせない）・ダイアログやメニューが開いているときは閉じない。
 * focused の欄（チャットの右の欄）はピントが中にあるときだけ、ほかの欄はピントが中の入れ子の欄にあれば閉じない（そちらに任せる）
 */
export function shouldClosePanelOnEsc(e: KeyInput, { rule, key, focusedKey, nestedFocus, dialogOpen }: EscContext): boolean {
  if (!matchKeyOf(e, panelKeys.close) || dialogOpen || rule === false) return false;
  return rule === "focused" ? focusedKey === key : !nestedFocus;
}

/** 欄のキーを受ける（Panel が呼ぶ。欄が開いている間だけ）: 閉じるキーで閉じる（欄の決まりの closeOnEsc。いつも開いておく欄・画面そのものの欄 frame.fixed は閉じない） */
export function usePanelShortcuts(panel: PanelController, frame: PanelFrame | undefined) {
  const rules = surfaceOf(panel.surface);
  const rule = frame?.fixed || rules?.alwaysOpen ? false : (rules?.closeOnEsc ?? false);
  useWindowEvent(
    "keydown",
    (e) => {
      // 閉じるキーでなければ、ピントのある欄を探さない
      if (!matchKeyOf(e, panelKeys.close)) return;
      const close = shouldClosePanelOnEsc(e, {
        rule,
        key: panel.key,
        focusedKey: focusedPanelKey(),
        nestedFocus: focusInNestedPanel(panel.key),
        dialogOpen: overlayOpen(),
      });
      if (close) panel.close();
    },
    panel.panelOpen && rule !== false,
  );
}
