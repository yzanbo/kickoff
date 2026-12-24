import "./ExpiryPage.css";
import type { ReactNode } from "react";
import { ClockFading } from "lucide-react";
import { CHAT_EXPIRY_DAYS, CHAT_EXPIRY_LABEL, CHAT_EXPIRY_NOTICE_DAYS } from "@shared/chat/expiry";
import type { ChatExpiryItem } from "@shared/chatExpiry/types";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { AllViewError, AllViewNote, AllViewPage } from "@/features/projects/ui";
import { useDraftedChatIds } from "@/features/chat/ui";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ProgressiveItems } from "@/foundation/ui/kit/ProgressiveRows";
import { useChatExpiry } from "./api";
import { trashAllWaiting } from "./expiryActions";
import { isWaiting, splitByKind } from "./expiryModel";
import { ExpiryRow } from "./ExpiryRow";

/** もうすぐ消えるチャット（左のサイドバーの行から開く）: 確かめてから消すもの（アーカイブしていない）と、確認なしで消えるもの（アーカイブした）を分けて並べる */
export function ExpiryPage() {
  const { data: items, error } = useChatExpiry();
  const drafted = useDraftedChatIds();
  const { confirm, auto } = splitByKind(items ?? []);
  const waiting = confirm.filter(isWaiting);
  return (
    <AllViewPage>
      <div className="expiry-page">
        <AllViewError message={error} />
        {items === undefined ? (
          !error && <AllViewNote>読み込み中…</AllViewNote>
        ) : items.length === 0 ? (
          <EmptyState icon={ClockFading} title={`${CHAT_EXPIRY_LABEL}はありません`}>
            {CHAT_EXPIRY_DAYS} 日動いていないチャットは、消える前にここに出ます。ずっと残したいチャットは、固定しておくと出ません。
          </EmptyState>
        ) : (
          <>
            <p className="muted small">
              {CHAT_EXPIRY_DAYS} 日動かないとゴミ箱に入るチャットを、残り {CHAT_EXPIRY_NOTICE_DAYS} 日から並べています。ゴミ箱に入ったあとも、{TRASH_KEEP_DAYS} 日は元に戻せます。ずっと残したいチャットは、固定しておくと出ません。
            </p>
            <ExpirySection title="アーカイブしていないチャット" note="確認するまで消えません。" items={confirm} drafted={drafted} action={waiting.length > 0 && <TrashAllButton items={waiting} />} />
            <ExpirySection title="アーカイブしたチャット" note="日数がなくなると、確認なしでゴミ箱に入ります。左上にこの行が見えていた日だけ数えます。" items={auto} drafted={drafted} />
          </>
        )}
      </div>
    </AllViewPage>
  );
}

function ExpirySection({ title, note, items, drafted, action }: { title: string; note: string; items: readonly ChatExpiryItem[]; drafted: ReadonlySet<number>; action?: ReactNode }) {
  if (items.length === 0) return null;
  return (
    <section className="expiry-section" aria-label={title}>
      <div className="section-head">
        <h2>
          {title} <span className="muted">{items.length}</span>
        </h2>
        {action}
      </div>
      <p className="muted small">{note}</p>
      <ul className="expiry-list">
        <ProgressiveItems items={items} render={(item) => <ExpiryRow key={item.chat_id} item={item} hasDraft={[item.chat_id, ...item.descendant_ids].some((id) => drafted.has(id))} />} />
      </ul>
    </section>
  );
}

/** 30 日たって確認を待っているものを、まとめてゴミ箱に入れる（件数を添えて 1 回だけ確かめる） */
function TrashAllButton({ items }: { items: readonly ChatExpiryItem[] }) {
  const { busy, run } = useAction();
  return (
    <button type="button" className="btn btn-danger" data-size="sm" disabled={busy !== null} onClick={() => void run("trash", () => trashAllWaiting(items))}>
      {CHAT_EXPIRY_DAYS} 日たった {items.length} 件を削除
    </button>
  );
}
