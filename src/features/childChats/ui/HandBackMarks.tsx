import "./HandBackMarks.css";
import { Inbox } from "lucide-react";
import { HANDOFF_VIA_MARKS, type ChatEventOf } from "@shared/chat/chatEvent";
import { useTicker } from "@/foundation/ui/hooks/useTicker";
import { formatFullDateTime, relativeTime } from "@/foundation/ui/lib/time";
import { useKnownChat } from "@/features/chat/ui";
import { revealInParent } from "./askChild";
import { useChildCard } from "./cards/childCards";

/**
 * 子チャットの作業の終わりの行の、渡したことの印（渡すたびに 1 つ。「渡しました · 入力欄へ · 5分前」。乗せると渡した日時）。
 * いちばん新しく渡した印は、渡した文が親の発言になっていれば押せて、親のその発言へ移る（親の発言のチップからは、逆にこの子チャットのカードへ移れる）。
 * 何分前かは 1 分ごとに描き直す
 */
export function HandBackMarks({ handoffs }: { handoffs: readonly ChatEventOf<"handoff">[] }) {
  useTicker(60_000);
  const first = handoffs.at(0);
  const child = useKnownChat(first ? first.chat_id : 0);
  // 渡した文の親の発言は、コアが作るカード用の要約から（いちばん新しく渡した分だけ）
  const card = useChildCard(child ? child.parent_chat_id : null, child ? child.id : 0);
  const handed = card ? card.handed : null;
  return handoffs.map((h) => {
    const label = (
      <>
        <Inbox size={11} aria-hidden />
        渡しました · {HANDOFF_VIA_MARKS[h.data.via]} · {relativeTime(h.created_at)}
      </>
    );
    const said = handed && handed.at === h.created_at ? handed.parent_event_id : null;
    const when = `${formatFullDateTime(h.created_at)} に親チャットに渡しました`;
    return child && said !== null ? (
      <button key={h.id} type="button" className="handoff-mark tag" data-tip={`${when}（押すと、親チャットのその発言へ）`} onClick={() => revealInParent(child, said)}>
        {label}
      </button>
    ) : (
      <span key={h.id} className="handoff-mark tag" title={when}>
        {label}
      </span>
    );
  });
}
