import { useEffect, useEffectEvent, type RefObject } from "react";
import type { CandidateReveal } from "@/features/tasks/ui/useCandidateEdit";
import { collapsesSettled, FRAME_CAP_MS, revealRow, ROW_WAIT_MS } from "./rowReveal";

/** 行の、ピントを置くボタン（候補の行はそのもの・フォルダは名前のボタン。名前を書いている間はない） */
const buttonOf = (row: Element): HTMLElement | null => (row instanceof HTMLButtonElement ? row : row.querySelector<HTMLElement>("button.custom-group-name"));

/**
 * 作った・名前を変え終えた候補の行（フォルダも）を見えるところまで動かし、focus ならその行へピントを戻す。閉じていたフォルダの奥なら、開き終えてから動かす
 * （開く途中の高さで合わせると、ずれるため）。ピントがどこかにあれば戻さない（待つ間に、利用者がほかを押したとき）
 */
export function useCandidateReveal(bodyRef: RefObject<HTMLElement | null>, reveal: CandidateReveal | null, onDone: () => void): void {
  const done = useEffectEvent(onDone);
  useEffect(() => {
    if (!reveal) return undefined;
    let waited = 0;
    let last = performance.now();
    let frame = 0;
    const step = (now: number) => {
      waited += Math.min(now - last, FRAME_CAP_MS);
      last = now;
      const body = bodyRef.current;
      const row = body?.querySelector(`[data-candidate-path="${CSS.escape(reveal.path)}"]`) ?? null;
      const button = row && buttonOf(row);
      if (body && row && (button || !reveal.focus) && collapsesSettled(row, body)) {
        revealRow(body, row);
        const lost = document.activeElement === null || document.activeElement === document.body;
        if (reveal.focus && lost) button?.focus({ preventScroll: true });
        return done();
      }
      if (waited > ROW_WAIT_MS) return done();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [reveal, bodyRef]);
}
