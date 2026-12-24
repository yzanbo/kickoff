// チャットごとの「自分と子孫」の表（タブの列のまとまりのチップがいくつ並んでも、チャットの一覧が変わるごとに 1 回だけ作る）
import type { Chat } from "@shared/chat/types";
import { useChatsWithChildren } from "@/features/chat/ui";
import { createSelector } from "@/foundation/ui/store";
import { familyIndex, type FamilyIndex } from "./familyCounts";

const familiesOf = createSelector<[Chat[]], FamilyIndex>((chats) => familyIndex(chats));

/** アーカイブしていないチャットのすべて（どのプロジェクトも。ノートのチャットを除く）から、チャットごとに自分と子孫を引く表 */
export const useChatFamilies = (): FamilyIndex => familiesOf(useChatsWithChildren());
