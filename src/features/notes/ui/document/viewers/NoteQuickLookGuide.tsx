import { FileText } from "lucide-react";
import { useEffect, useRef } from "react";
import { canQuickLook } from "@/foundation/ui/external/native";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { NoteHandOffButtons, quickLook } from "./NoteOutsideButtons";

/**
 * 欄の中に出さないファイルの案内: 名前・なぜ出さないか（message）・「クイックルックで見る」「既定のアプリで開く」「Finder で表示」。
 * auto なら、開いたときに 1 回だけクイックルックを出す。覚えは ref（部品の命の間）なので、タブを裏にして戻ったとき
 * （Activity で effect が流れ直す）・名前を変えたときは出し直さない
 */
export function NoteQuickLookGuide({ file, name, message, auto = false }: { file: string; name: string; message: string; auto?: boolean }) {
  const autoShown = useRef(false);
  useEffect(() => {
    if (!auto || autoShown.current || !canQuickLook()) return;
    autoShown.current = true;
    quickLook(file);
  }, [auto, file]);
  return (
    <EmptyState icon={FileText} title={name} actions={<NoteHandOffButtons file={file} />}>
      <p>{message}</p>
    </EmptyState>
  );
}
