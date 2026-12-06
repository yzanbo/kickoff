// 押したキーを受ける欄（キーを覚える欄 KeyCaptureField・押したキーで探す欄 ShortcutSearch）のキーの受け方と、押している修飾キーの表示。
// 押したキーは captureStep で振り分け、Tab・⇧Tab のほかはここで使い切る（どこでも効くキー・ダイアログの Esc・アプリのメニューのキーとしては走らせない）。
// 2 回押すキー（修飾キー 2 回・1 つ目のあとに続きを待つ）は sequenceCaptureModel.ts の決まりで受ける
import { useEffect, useEffectEvent, useState, type KeyboardEvent } from "react";
import { createDoubleTap, type TapKey } from "@shared/foundation/doubleTap";
import { doubleTap, modifiersLabel, type KeyCombo, type KeyEntry } from "@/foundation/ui/commands";
import { consumeKey, IS_MAC, isModifierKey } from "@/foundation/ui/lib/keys";
import { captureStep, type CaptureStep } from "./keyCaptureModel";
import { firstStepToWait, SECOND_KEY_WAIT_MS, secondStep, takesSequences } from "./sequenceCaptureModel";

/** 覚えなかったキー（1〜9 をまとめて持つ項目で数字のないキー・覚えられないキー） */
export type RefusedKey = "needDigit" | "unknown";

/** 修飾キー 2 回を数える知らせ（欄で押したキー） */
const tapKeyOf = (e: KeyboardEvent): TapKey => ({ type: e.type === "keyup" ? "up" : "down", key: e.key, time: e.timeStamp, composing: e.nativeEvent.isComposing, repeat: e.repeat });

/**
 * entry は覚える項目（null なら押したキーをそのまま。探すとき）。set は覚えたキー、close は Enter・Esc を単独で押したとき（何も変えずに閉じる）、
 * refuse は覚えなかったキー（押している修飾キーの表示は残すので、消すなら refuse の中で setHeld("")。省けば何もしない）。
 * waiting は、続きを待っている 1 つ目（待っていなければ null。欄の下に減っていく線と案内を出す）
 */
export function useKeyCapture(
  entry: KeyEntry | null,
  { set, close, refuse }: { set: (keys: readonly KeyCombo[]) => void; close: () => void; refuse?: (kind: RefusedKey) => void },
) {
  // 押している修飾キー（「⇧⌘」。続くキーを待つ間だけ欄に出す）
  const [held, setHeld] = useState("");
  const [waiting, setWaiting] = useState<KeyCombo | null>(null);
  const [countTap] = useState(() => createDoubleTap(IS_MAC));
  const sequences = takesSequences(entry);

  // 待つ時間が過ぎたら 1 回押しに決める
  const finishWaiting = useEffectEvent(() => {
    if (waiting === null) return;
    setWaiting(null);
    set([waiting]);
  });
  useEffect(() => {
    if (waiting === null) return;
    const timer = setTimeout(finishWaiting, SECOND_KEY_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const apply = (step: CaptureStep) => {
    if (step.kind === "hold") setHeld(step.held);
    else if (step.kind === "needDigit" || step.kind === "unknown") refuse?.(step.kind);
    else {
      setHeld("");
      if (step.kind === "close") close();
      else if (step.kind === "set") set(step.keys);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (sequences) countTap(tapKeyOf(e));
    if (waiting !== null) {
      consumeKey(e, { immediate: true });
      const step = secondStep(e, waiting);
      if (step.kind !== "hold") setWaiting(null);
      apply(step);
      return;
    }
    const step = captureStep(e, entry);
    // Tab・⇧Tab はふつうの欄と同じく、ピントを次・前へ動かす（使い切らない）
    if (step.kind !== "pass") consumeKey(e, { immediate: true });
    const first = step.kind === "set" ? firstStepToWait(entry, step.keys) : null;
    if (first === null) apply(step);
    else {
      setHeld("");
      setWaiting(first);
    }
  };
  // 修飾キーを離したら、押したままのものだけを出す。修飾キーだけを 2 回押したら、その 2 回押すキーに決める
  const onKeyUp = (e: KeyboardEvent) => {
    const mod = sequences ? countTap(tapKeyOf(e)) : null;
    if (mod !== null && waiting === null) apply({ kind: "set", keys: [doubleTap(mod)] });
    else if (isModifierKey(e)) setHeld(modifiersLabel(e));
  };

  return { held, setHeld, waiting, onKeyDown, onKeyUp };
}
