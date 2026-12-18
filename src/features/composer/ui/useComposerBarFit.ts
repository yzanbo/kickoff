import { useCallback } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { useOverflowCompact } from "@/foundation/ui/hooks/useOverflowCompact";

/**
 * チャット欄の下の行（左の道具と選択・右の操作）を 1 行に収める段階（決め打ちの欄の幅では切り替えない。useOverflowCompact）:
 * 1 行に入らなくなったら、まず fit-narrow（▾ を消し、推論の深さ・権限モードをアイコンだけに）、それでも入らなければ fit-tight
 * （送り方の切り替え「あとで / いま」もアイコンだけに）、それでも入らなければ fit-min（要約のボタンを隠す。要約は右クリック・キーで頼める）。欄の幅の決め打ち（560px / 420px など）で切り替えると、作業中に右の操作
 * （送り方の切り替え・中断）が増えたとき、アイコンになる前に左の道具が 2 行に折り返す。
 * contentKey は、欄の幅が変わらなくても中身の幅が変わるもの（作業中か・選んだモデルなど）。変わったら測り直す
 */
export function useComposerBarFit(contentKey: string) {
  const narrow = useOverflowCompact<HTMLDivElement>(contentKey);
  // 2 段階目は、1 段階目で詰めた中身の幅で測る（1 段階目が変わったら測り直す）
  const tight = useOverflowCompact<HTMLDivElement>(`${contentKey}|${narrow.compact}`);
  // 3 段階目も同じく、2 段階目で詰めた中身の幅で測る
  const min = useOverflowCompact<HTMLDivElement>(`${contentKey}|${narrow.compact}|${tight.compact}`);
  const { ref: narrowRef } = narrow;
  const { ref: tightRef } = tight;
  const { ref: minRef } = min;
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      narrowRef.current = el;
      tightRef.current = el;
      minRef.current = el;
    },
    [narrowRef, tightRef, minRef],
  );
  const isTight = narrow.compact && tight.compact;
  return { ref, className: cx(narrow.compact && "fit-narrow", isTight && "fit-tight", isTight && min.compact && "fit-min") };
}
