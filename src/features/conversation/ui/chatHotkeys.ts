import type { RefObject } from "react";
import { matchKeyOf, type KeyEntry } from "@/foundation/ui/commands";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { behindModal } from "@/foundation/ui/lib/overlays";
import { lastPressedElement, lastPressedScreen } from "@/features/chat/ui";

// チャットの画面のキー（conversationKeys の検索・指示の履歴・前後の自分の指示・一番下へと、chatKeys の既読と未読）を、
// ピントがそのチャットにあるときだけ受け取る仕組み

/**
 * キーをこのチャット（root）で受け取るか: ピントがこのチャットの中にある、または pressed のときは、どこにもピントがなく最後に押したのがこのチャット。
 * 隠れているタブ・閉じたパネル・開いているダイアログ（画像を大きく見ているなど）の後ろのチャットでは受け取らない
 */
function isChatTarget(root: HTMLElement | null, pressed = false): boolean {
  if (!root || !root.offsetParent || root.closest("[inert]") || behindModal(root)) return false;
  const active = document.activeElement;
  if (root.contains(active)) return !inNestedPanel(root, active);
  return pressed && (!active || active === document.body) && lastPressedScreen()?.root.current === root && !inNestedPanel(root, lastPressedElement());
}

/**
 * el が、このチャットの画面の中の右の欄（入れ子の欄）にあるか。そこでのキーは右の欄（のタブ）が受け取る
 * （右の欄の中の検索のキーは、親のチャットの検索ではなく、表示しているタブの中を探す。右の欄の子チャットは、自分の画面のキーとして受け取る）
 */
function inNestedPanel(root: HTMLElement, el: Element | null): boolean {
  const panel = el?.closest("[data-panel-key^='agents:']");
  return Boolean(panel && panel !== root && root.contains(panel));
}

/**
 * このチャットのキー: キーの登録の一覧の項目 entry のいまのキーを押し（matchKeyOf。変換中のキーは合わない）、このチャットで受け取るとき（isChatTarget）だけ
 * handler を呼ぶ（既定の動きを止めるのは handler）。
 * capture: ほかより先に受け取る（縦スライドのプロジェクトの切り替え・アプリ全体のページの中を探すキーより優先する）。
 * pressed: どこにもピントがないときも、最後に押したのがこのチャットなら受け取る（押した画面はチャットの画面の登録簿 chatScreens.ts が見る）
 */
export function useChatHotkey(
  root: RefObject<HTMLElement | null>,
  entry: KeyEntry,
  handler: (e: KeyboardEvent) => void,
  { enabled = true, capture = false, pressed = false }: { enabled?: boolean; capture?: boolean; pressed?: boolean } = {},
) {
  useWindowEvent(
    "keydown",
    (e) => {
      if (matchKeyOf(e, entry) && isChatTarget(root.current, pressed)) handler(e);
    },
    enabled,
    capture,
  );
}
