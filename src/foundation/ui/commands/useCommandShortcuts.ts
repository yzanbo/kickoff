import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { commandContext, runCommandKey } from "./commands";

/** キーを覚える欄（ショートカットの一覧で、新しいキーを押して覚えさせる欄）に付ける印。この中で押したキーは、どこでも効くキーとして走らせない */
export const keyCaptureProps = { "data-key-capture": "" } as const;

const inKeyCapture = (e: KeyboardEvent): boolean => e.target instanceof Element && e.target.closest("[data-key-capture]") !== null;

/**
 * 殻が 1 回: window の keydown でキーの登録の一覧を引いて、どこでも効くキーを走らせる（capture の項目はほかより先に受け、受けたらほかへ渡さない = ターミナルに入れない）。
 * キーを覚える欄の中のキーは、欄が覚えるので走らせない（capture の段はその欄より先に来るため、ここで見分ける）
 */
export function useCommandShortcuts(window: "main" | "popout"): void {
  const onKey = (phase: "capture" | "bubble") => (e: KeyboardEvent) => {
    if (inKeyCapture(e) || !runCommandKey(e, commandContext(window, e), phase)) return;
    e.preventDefault();
    if (phase === "capture") e.stopPropagation();
  };
  useWindowEvent("keydown", onKey("bubble"));
  useWindowEvent("keydown", onKey("capture"), true, true);
}
