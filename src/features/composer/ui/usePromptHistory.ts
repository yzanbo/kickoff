import { useState, type KeyboardEvent, type RefObject } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { composerKeys } from "./keys";
import { historyMove } from "./promptHistoryKeys";

/**
 * チャット欄で、前に送った自分の発言を呼び出す（composer.recallOlder・recallNewer。既定 ↑↓）。
 * prompts（新しい順）がなければ使わない（新しいチャットの入力欄）。判定は promptHistoryKeys.ts の historyMove
 */
export function usePromptHistory({
  prompts,
  text,
  setText,
  textareaRef,
}: {
  prompts: string[] | undefined;
  text: string;
  setText: (text: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  // いま出している発言の位置（-1 = 呼び出していない）
  const [index, setIndex] = useState(-1);
  // 呼び出した文を書き換えずに出している間（/ と @ の候補を出さない）
  const recalled = index >= 0 && prompts?.[index] === text;

  /** キーを履歴に使ったら true */
  const handleKey = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    // 日本語入力の変換中・修飾キー付きは、普通の操作に任せる（matchKeyOf が合わせない）
    const direction = matchKeyOf(e, composerKeys.recallOlder) ? "older" : matchKeyOf(e, composerKeys.recallNewer) ? "newer" : null;
    if (!prompts || !direction) return false;
    const el = e.currentTarget;
    const next = historyMove({ direction, prompts, index, text, selectionStart: el.selectionStart, selectionEnd: el.selectionEnd });
    if (!next) return false;
    e.preventDefault();
    setIndex(next.index);
    setText(next.text);
    requestAnimationFrame(() => textareaRef.current?.setSelectionRange(next.caret, next.caret));
    return true;
  };

  // 送って空になったら、index は残っていても空の入力欄として扱われ、次に呼び出すのはいちばん新しい発言から
  return { recalled, handleKey };
}
