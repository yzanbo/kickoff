import { useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Attachment } from "@shared/chat/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/conversation/ui/storage";
import type { PromptList } from "./promptHistory";
import { promptAround } from "./promptNav";
import { readingLine, readingPromptId, type PinnedHold } from "./readingPromptId";

const NO_ATTACHMENTS: Attachment[] = [];

/**
 * 読んでいる指示（読んでいる返答の元の自分の発言。いつも出しておき、スクロールに合わせて中身を変える。
 * 見出しの行のボタン・設定の「表示」で出さないこともできる）。
 * 描いた行（仮想スクロールが描く行を変えた回数 drawn）・最後の項目・出すかが変わったら確かめ直す（スクロールしなくても、開いたときから出す）。スクロールしたら update を呼ぶ。
 * DOM から読むのは記録の ID だけで、文・回答・種類・添付は指示の一覧から引く。同じ発言のままならスクロールのたびに描き直さない。
 * 出している指示は、選んだときの線を覚えて、そこより下へ戻るまで出し続ける（`PinnedHold`。そうしないと、高さの違う指示の境目で、
 * 出す指示が替わると流れの上端が動いてまた元の指示に戻り、一番下に付いていく間は毎フレーム替わり続ける）。
 * この行の高さが変わったときに流れのスクロールを合わせて中身を止めることはしない（止めると、上へ戻って高い指示に替わったときに次の吹き出しがこの行の下に回り込み、また替わった。
 * 動かさなければ、中身は境目から離れる向きに動く）
 */
export function useReadingPrompt(timeline: RefObject<HTMLElement | null>, prompts: PromptList, drawn: number, lastKey: string | undefined) {
  const [hidden] = useSetting(storage.settings.readingPromptHidden);
  const [pinnedId, setPinnedId] = useState<number>();
  const current = useRef<number>(undefined);
  const hold = useRef<PinnedHold>(undefined);
  const update = () => {
    const el = timeline.current;
    const next = !el || hidden ? undefined : readingPromptId(el, prompts, hold.current);
    if (current.current === next) return;
    current.current = next;
    hold.current = el && next !== undefined ? { id: next, line: readingLine(el) } : undefined;
    setPinnedId(next);
  };
  const pinned = pinnedId === undefined ? undefined : prompts.historyById.get(pinnedId);
  // 描き直したとき（描いた行・最後の行・出すかが変わったとき）に読み直す
  const updateOnDraw = useEffectEvent(update);
  useLayoutEffect(() => {
    updateOnDraw();
  }, [drawn, lastKey, hidden]);
  // 読んでいる指示の ↑ / ↓ を押せるか（貼り付けたのが質問への回答なら、その前後に指示があるか）と、貼り付けた指示の添付
  return {
    /** 読んでいる指示に出す指示（出さない・まだ流れていないときは undefined） */
    pinned: hidden ? undefined : pinned,
    // 質問への回答の添付は読んでいる指示に出さない（吹き出しの中だけ）
    attachments: (pinned && !pinned.answers && pinned.attachments) || NO_ATTACHMENTS,
    hasPrev: pinned !== undefined && promptAround(prompts.ids, pinned.id, -1) !== undefined,
    hasNext: pinned !== undefined && promptAround(prompts.ids, pinned.id, 1) !== undefined,
    update,
  };
}
