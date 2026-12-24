import { Archive } from "lucide-react";
import type { Chat } from "@shared/chat/types";
import { confirmArchiveChats } from "@/features/chat/ui";
import { IconButton } from "@/foundation/ui/kit/IconButton";

/**
 * 「既読」の列の見出しに置く、列のチャットをすべてアーカイブするボタン（アーカイブ済みは数えない）。確かめの文と、断られたものの知らせは、選んだチャットをまとめてアーカイブするときと同じ。
 * 1 回押すだけで列がまるごと動くので、アーカイブの確かめを切っていても聞く
 */
export function ArchiveAllButton({ chats }: { chats: readonly Chat[] }) {
  const targets = chats.filter((r) => !r.archived_at);
  if (targets.length === 0) return null;
  return (
    <IconButton
      icon={Archive}
      iconSize={13}
      label="既読をすべてアーカイブ"
      title={`既読の ${targets.length} 件をすべてアーカイブ`}
      onClick={() => void confirmArchiveChats(targets, { always: true })}
    />
  );
}
