import { MailOpen } from "lucide-react";
import type { Chat } from "@shared/chat/types";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { eachChat } from "@/features/chat/ui/chatActions";
import { readHolds } from "@/features/chat/ui/state/readHolds";
import { useChatStates } from "@/features/chat/ui/state/chatStates";
import { bulkSeenLabel, bulkSeenNote, planBulkSeen, type BulkSeenPlan } from "@/features/chat/ui/state/bulkSeenModel";
import { useChats, useChildChats } from "@/features/chat/ui/store/knownChats";

/** 未読の印だけを消す（失敗は残す。手で未読にした覚えも外す）。消せなかったものは最後にまとめて知らせる */
export const markTargetsSeen = (plan: BulkSeenPlan) =>
  eachChat(plan.targets, "既読にできませんでした", (chat) => {
    readHolds.release(chat.id);
    return chatsApi.clearUnread(chat.id);
  });

/** 項目の見た目（0 件なら押せない。残る失敗があれば右に添える） */
function BulkSeenMenuItem({ plan, disabled = false }: { plan: BulkSeenPlan; disabled?: boolean }) {
  const note = bulkSeenNote(plan);
  return (
    <MenuItem disabled={disabled || plan.targets.length === 0} onSelect={() => void markTargetsSeen(plan)}>
      <MailOpen size={14} /> {bulkSeenLabel(plan)}
      {note && <span className="menu-item-note">{note}</span>}
    </MenuItem>
  );
}

/**
 * まとまりの見出しの右クリックの「◯ 件を既読にする」（サイドバーのまとまり・ボードの見出し）。chats はそのまとまりに並ぶチャット（閉じていても・入れ子の内側も）で、
 * 子・孫も一緒に変える（planBulkSeen）。アーカイブ済みのチャットがあるときだけ、アーカイブ済みの子も引けるよう読む。
 * chats はメニューを開いたときのものなので、開いている間に届いた変化（既読になった・作業が始まった）に合わせて、購読した一覧からいまの値に引き直す（消えたものは外す）
 */
export function BulkSeenItem({ chats }: { chats: readonly Chat[] }) {
  const archived = chats.some((c) => c.archived_at !== null);
  const list = useChats({ archived }).chats;
  const childrenOf = useChildChats({ archived });
  const { stateOf } = useChatStates();
  const byId = new Map(list.map((c) => [c.id, c]));
  // 親のないチャットは一覧から、子チャット（要対応などで親の外に並ぶもの）は親の子から引く
  const live = chats.flatMap((c) => (c.parent_chat_id === null ? byId.get(c.id) : childrenOf.get(c.parent_chat_id)?.find((x) => x.id === c.id)) ?? []);
  return <BulkSeenMenuItem plan={planBulkSeen(live, (id) => childrenOf.get(id), stateOf)} />;
}

/** プロジェクトの見出しの右クリックの「◯ 件を既読にする」（アーカイブ済みも含めて全部。アーカイブ済みを読み終えるまでは押せない = 件数が足りないまま変えない） */
export function ProjectBulkSeenItem({ projectId }: { projectId: number }) {
  const { chats, loaded } = useChats({ projectId, archived: true });
  const childrenOf = useChildChats({ archived: true });
  const { stateOf } = useChatStates();
  return <BulkSeenMenuItem plan={planBulkSeen(chats, (id) => childrenOf.get(id), stateOf, { withArchived: true })} disabled={!loaded} />;
}

/**
 * 並んでいるチャットだけを既読にする計画（状態ごとの一覧の「◯ 件を既読にする」）。子孫はたどらない（一覧に並ぶ未読だけが対象で、件数は並ぶ数とそろう）。
 * chats は購読した一覧のいまの値を渡す（描くたびに作り直す）
 */
export function useListedSeenPlan(chats: readonly Chat[]): BulkSeenPlan {
  const { stateOf } = useChatStates();
  return planBulkSeen(chats, () => undefined, stateOf);
}
