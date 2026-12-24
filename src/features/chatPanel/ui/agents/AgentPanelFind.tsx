import { useState } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { FindBar } from "@/foundation/ui/kit/FindBar";
import { behindModal } from "@/foundation/ui/lib/overlays";
import { lastPressedElement } from "@/features/chat/ui";
import { openEditorFind } from "@/foundation/ui/code/editorFind";
import { chatPanelKeys } from "@/features/chatPanel/ui/keys";

/**
 * チャットの画面の右の欄の検索のキー（chatPanelKeys.findInSide。既定は ⌘F。タブの中の文字を探す）。ピントが右の欄の中にある（どこにもピントがなければ、最後に右の欄を押した）とき、
 * 表示しているタブで探す: ノート（CodeMirror）はエディタの検索の欄（見えていない行も探せる。editorFind.ts）、
 * 子チャットはその画面のチャットの検索に任せ、サブエージェントは欄の右上に検索の欄（FindBar）を出して、画面の文字に印を付ける。
 * エディタの中にピントがあれば、そのエディタが自分で受け取る
 */
export function AgentPanelFind({ panelKey }: { panelKey: string }) {
  // 検索の欄を出している欄と、探しているタブの中身（閉じていれば null）・検索のキーを押した回
  const [found, setFound] = useState<{ panel: HTMLElement; target: HTMLElement } | null>(null);
  const [signal, setSignal] = useState(0);

  useWindowEvent(
    "keydown",
    (e) => {
      if (!matchKeyOf(e, chatPanelKeys.findInSide)) return;
      const active = document.activeElement;
      const idle = !active || active === document.body;
      const panel = [...document.querySelectorAll<HTMLElement>(`[data-panel-key="${CSS.escape(panelKey)}"]`)].find(
        (p) => p.offsetParent && (p.contains(active) || (idle && p.contains(lastPressedElement()))),
      );
      if (!panel || behindModal(panel)) return;
      const focusedHere = panel.contains(active);
      // エディタ（ノートの CodeMirror）の中なら、その検索に任せる
      if (active?.closest(".cm-editor, .monaco-editor")) return;
      const from = (focusedHere ? active : lastPressedElement())?.closest<HTMLElement>(".panel-tab-page");
      const page = from && !from.hidden ? from : panel.querySelector<HTMLElement>(".panel-tab-page:not([hidden])");
      if (!page) return;
      // 子チャットは、その画面のチャットの検索に任せる
      if (page.querySelector(".chat-find")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // ノート・ファイルの編集は、エディタの検索の欄を開く
      if (openEditorFind(page)) {
        setFound(null);
        return;
      }
      setFound({ panel, target: page });
      setSignal((n) => n + 1);
    },
    true,
    true,
  );

  if (!found) return null;
  return <FindBar target={found.target} host={found.panel} focusSignal={signal} placeholder="このタブを検索" onClose={() => setFound(null)} />;
}
