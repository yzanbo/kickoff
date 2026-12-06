// 2 つ続けるキーの 2 つ目を待っている間の、画面の下の知らせ（時間切れはないので、閉じるまで出し続ける。閉じるボタンで待つのもやめる）。
// 待つ・やめるの判定は commands の keySequences.ts（キーの土台は kit を読まないので、知らせは殻が出す）
import { keyLabel, pendingStep, stopWaiting } from "@/foundation/ui/commands";
import { showStickyToast } from "@/foundation/ui/kit/toast";

/** 待っている 1 つ目の知らせの文 */
export const keyWaitMessage = (first: string, mac?: boolean): string => `${keyLabel(first, mac)} が押されました。次のキーを待っています（Esc でやめる）`;

/** 殻が 1 回: 待ち始めたら知らせを出し、やめたら閉じる。やめるときは返り値を呼ぶ */
export function startKeyWaitHint(): () => void {
  let close: (() => void) | null = null;
  const sync = () => {
    close?.();
    close = null;
    const first = pendingStep.get();
    if (first === null) return;
    close = showStickyToast(keyWaitMessage(first), () => {
      close = null;
      stopWaiting();
    });
  };
  const off = pendingStep.subscribe(sync);
  return () => {
    off();
    close?.();
  };
}
