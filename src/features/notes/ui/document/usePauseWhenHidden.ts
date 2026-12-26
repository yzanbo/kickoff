import { useEffect, type RefObject } from "react";
import { usePageVisible } from "@/foundation/ui/hooks/pageVisible";

// 見えなくなったら（裏のタブにした・欄を閉じた・外した）音声・動画を止める。裏のタブは隠すだけで要素は残るので、止めないと音だけ鳴り続ける。
// 見える所に戻しても、続きは利用者が鳴らす
export function usePauseWhenHidden(media: RefObject<HTMLMediaElement | null>) {
  const visible = usePageVisible();
  useEffect(() => {
    if (!visible) return;
    const el = media.current;
    return () => el?.pause();
  }, [visible, media]);
}
