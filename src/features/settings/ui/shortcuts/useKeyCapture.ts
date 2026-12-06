// 押したキーを受ける欄（キーを覚える欄 KeyCaptureField・押したキーで探す欄 ShortcutSearch）のキーの受け方と、押している修飾キーの表示。
// 押したキーは captureStep で振り分け、Tab・⇧Tab のほかはここで使い切る（どこでも効くキー・ダイアログの Esc・アプリのメニューのキーとしては走らせない）
import { useState, type KeyboardEvent } from "react";
import { modifiersLabel, type KeyCombo, type KeyEntry } from "@/foundation/ui/commands";
import { consumeKey, isModifierKey } from "@/foundation/ui/lib/keys";
import { captureStep } from "./keyCaptureModel";

/** 覚えなかったキー（1〜9 をまとめて持つ項目で数字のないキー・覚えられないキー） */
export type RefusedKey = "needDigit" | "unknown";

/**
 * entry は覚える項目（null なら押したキーをそのまま。探すとき）。set は覚えたキー、close は Enter・Esc を単独で押したとき（何も変えずに閉じる）、
 * refuse は覚えなかったキー（押している修飾キーの表示は残すので、消すなら refuse の中で setHeld("")。省けば何もしない）
 */
export function useKeyCapture(
  entry: KeyEntry | null,
  { set, close, refuse }: { set: (keys: readonly KeyCombo[]) => void; close: () => void; refuse?: (kind: RefusedKey) => void },
) {
  // 押している修飾キー（「⇧⌘」。続くキーを待つ間だけ欄に出す）
  const [held, setHeld] = useState("");

  const onKeyDown = (e: KeyboardEvent) => {
    const step = captureStep(e, entry);
    // Tab・⇧Tab はふつうの欄と同じく、ピントを次・前へ動かす（使い切らない）
    if (step.kind !== "pass") consumeKey(e, { immediate: true });
    if (step.kind === "hold") setHeld(step.held);
    else if (step.kind === "needDigit" || step.kind === "unknown") refuse?.(step.kind);
    else {
      setHeld("");
      if (step.kind === "close") close();
      else if (step.kind === "set") set(step.keys);
    }
  };
  // 修飾キーを離したら、押したままのものだけを出す
  const onKeyUp = (e: KeyboardEvent) => {
    if (isModifierKey(e)) setHeld(modifiersLabel(e));
  };

  return { held, setHeld, onKeyDown, onKeyUp };
}
