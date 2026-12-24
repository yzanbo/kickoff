import type { CSSProperties } from "react";
import { Folder, SquarePen } from "lucide-react";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ToneChip } from "@/foundation/ui/kit/ToneChip";
import type { GroupBoardState } from "./useGroupBoard";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { GroupNameInput, UNGROUPED_SORT_ID } from "@/features/groups/ui";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { open } from "@/foundation/ui/navigation/open";
import { BulkSeenItem, NewChatItem, startChatAt } from "@/features/chat/ui";

/**
 * グループの列・リストのまとまりの見出し（全プロジェクトのボードの「列: グループ」）。group が null なら「No Chat Group」。
 * 見出しをドラッグしてグループ・「No Chat Group」を並べ替え、名前のダブルクリックで名前を変え、右クリック・「…」でメニュー（「No Chat Group」の右クリックは「新しいチャット」と「◯ 件を既読にする」）。
 * 「◯ 件を既読にする」は列に並ぶチャット chats（アーカイブ済みを出していればそれも）と、その子・孫をまとめて既読にする。
 * 鉛筆とメニューのいちばん上の「新しいチャット」は、列の並ぶ所（board.newChat。レーンの作業場所・タスク）とそのグループで始め、メニューにはどこで始めるか（グループ・作業場所のバッジ）を添える
 * （チャットの右クリックと同じ NewChatItem）。始められない所（フォルダの見つからない作業場所のレーンの中）では、どちらも出さない。
 * 名前と件数は列の色のバッジ（ToneChip）に入れる: グループはその色（ChatGroup.hue。サイドバー・タブのまとまりと同じ）、「No Chat Group」は灰
 */
export function GroupColumnHead({ group, count, chats, board }: { group: ChatGroup | null; count: number; chats: readonly Chat[]; board: GroupBoardState }) {
  if (!group) return <UngroupedColumnHead count={count} chats={chats} board={board} />;
  const { actions, newChat } = board;
  const renaming = actions.isRenaming(group);
  const seen = <BulkSeenItem chats={chats} />;
  return (
    <header
      className="column-head group-column-head"
      draggable={!renaming}
      title="ドラッグでグループを並べ替える（右クリックでメニュー）"
      onContextMenu={(e) => actions.menu.openFor(group, e, seen)}
      {...board.reorder.handle(group.id)}
    >
      {renaming ? (
        <>
          <Folder size={13} className="muted" aria-hidden />
          <GroupNameInput group={group} onSubmit={(name) => actions.rename(group, name)} onCancel={actions.endRename} />
        </>
      ) : (
        <ToneChip
          className="group-hued"
          style={{ "--hue": group.hue } as CSSProperties}
          icon={<Folder size={13} aria-hidden />}
          label={group.name}
          count={count}
          onLabelDoubleClick={() => actions.startRename(group)}
        />
      )}
      {/* 名前の編集中は、ほかの操作を隠す */}
      {!renaming && (
        <>
          {newChat && <IconButton icon={SquarePen} label={`${group.name} に新しいチャット`} title={`「${group.name}」に新しいチャット`} onClick={() => startChatAt({ ...newChat, group: group.id }, open)} />}
          {actions.menu.button(group, seen)}
        </>
      )}
    </header>
  );
}

/** 「No Chat Group」の列の見出し（ドラッグで並べ替え・鉛筆と右クリックの「新しいチャット」でグループなしのチャットを始める。右クリックで列のチャットをまとめて既読にする） */
function UngroupedColumnHead({ count, chats, board }: { count: number; chats: readonly Chat[]; board: GroupBoardState }) {
  const menu = useContextMenu();
  const { newChat } = board;
  return (
    <header
      className="column-head group-column-head"
      draggable
      title={newChat ? "ドラッグで並べ替える（右クリックで新しいチャット）" : "ドラッグで並べ替える（右クリックでメニュー）"}
      onContextMenu={(e) => {
        e.stopPropagation();
        menu.open(e);
      }}
      {...board.reorder.handle(UNGROUPED_SORT_ID)}
    >
      <ToneChip label={NO_GROUP_LABEL} count={count} />
      {newChat && <IconButton icon={SquarePen} label={`${NO_GROUP_LABEL} で新しいチャット`} title="新しいチャット" onClick={() => startChatAt(newChat, open)} />}
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label={`「${NO_GROUP_LABEL}」の操作`} onClose={menu.close}>
          {menuGroups([[newChat && <NewChatItem key="new" place={newChat} sameAs="" />], [<BulkSeenItem key="seen" chats={chats} />]])}
        </PopupMenu>
      )}
    </header>
  );
}
