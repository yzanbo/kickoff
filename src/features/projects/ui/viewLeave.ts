// プロジェクトの画面を離れる前の確かめ: 中の部品は書きかけ（DB の表の変更など）を土台の未保存の登録簿に置き場所の名前 unsavedSurface で出し、
// 入れ物（ツールパネル）は画面・作業場所を替える前にその名前で聞く
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";
import { hasUnsaved } from "@/foundation/ui/document/unsaved";
import type { ProjectViewPlace } from "./projectViews";

/** 画面 1 つの、未保存の登録簿の置き場所の名前（真ん中・ツールパネルはプロジェクトごと、画面ごとに分かれる） */
export const projectViewSurface = ({ place, projectId, view }: { place: ProjectViewPlace; projectId: number; view: string }): string =>
  `project-view:${place}-${projectId}:${view}`;

/** その画面を離れてよいか（書きかけがあれば保存するかを聞く。なければ聞かずに true） */
export const confirmLeaveView = (surface: string, action: string): Promise<boolean> => confirmLeave((e) => e.surface === surface, { action });

/** いま聞いている替え先が value か（本体は undefined なので、「聞いていない」（null）と取り違えない） */
export const isAskedFor = <T,>(asked: { value: T } | null, value: T): boolean => asked !== null && asked.value === value;

/**
 * 出すもの（画面の名前・作業場所）を wanted に替える前に、いま出しているものの書きかけを確かめる。
 * 書きかけがなければ描くときにすぐ替え、あれば聞いてから替える（やめたら revert(いま出しているもの) で頼んだ側を元に戻す）
 */
export function useLeaveGuard<T>(wanted: T, surfaceOf: (shown: T) => string, revert: (shown: T) => void, action: string): T {
  const [shown, setShown] = useState(wanted);
  const asking = wanted !== shown && hasUnsaved((e) => e.surface === surfaceOf(shown));
  if (wanted !== shown && !asking) setShown(wanted);
  // 同じ頼みを 2 回聞かない（StrictMode の effect の流し直し）
  const asked = useRef<{ value: T } | null>(null);
  const ask = useEffectEvent((target: T) => {
    void confirmLeaveView(surfaceOf(shown), action).then((ok) => {
      if (!isAskedFor(asked.current, target)) return;
      asked.current = null;
      if (ok) setShown(target);
      else revert(shown);
    });
  });
  useEffect(() => {
    if (!asking || isAskedFor(asked.current, wanted)) return;
    asked.current = { value: wanted };
    ask(wanted);
  }, [asking, wanted]);
  return shown;
}
