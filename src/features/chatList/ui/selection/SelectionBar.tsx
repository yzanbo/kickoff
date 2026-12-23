import "./SelectionBar.css";
import { Archive, ArchiveRestore, FolderInput, MailOpen, Trash2, X } from "lucide-react";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { useCommandHandler, useCommandKeyProps } from "@/foundation/ui/commands";
import { selectionClears } from "./selectionClears";
import { canMarkSeen, chatCommands, confirmArchiveChats, confirmDeleteChats, markChatsSeen } from "@/features/chat/ui";
import { alert, reportFailure } from "@/foundation/ui/kit/ask";
import { planGroupDrop } from "../dropPlan";
import { chatDropLookup, dropChatsToGroup } from "../dropActions";
import type { Placement } from "@/foundation/ui/lib/floating";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import type { ChatSelection } from "./chatSelection";
import { canMoveToGroup, topmostChats } from "./selectionModel";
import { GroupPickMenu } from "@/features/groups/ui";

/**
 * サイドバーで複数選んだチャットを、まとめて操作する欄（選んでいるときだけ、一覧の下に出す）と、選んだ行の右クリックのメニュー。
 * アーカイブ（どれもアーカイブ済みなら戻す）・グループへ移す（同じプロジェクトのチャットだけのとき。親を選んでいない子チャットは親から外して入れる。
 * ドラッグでグループへ落としたときと同じ planGroupDrop。アーカイブ済みは戻さずグループだけ移す）・既読にする・削除。Esc で選ぶのをやめる。
 * chats は選べるチャット（サイドバーは子チャットも入れる）。アーカイブ・削除は子孫も一緒に扱うので、先祖と一緒に選んだ子チャットは送らない（topmostChats）
 */
export function SelectionBar({ selection, chats, groups }: { selection: ChatSelection; chats: Record<number, Chat[]>; groups: Record<number, ChatGroup[]> }) {
  // 移動先のグループを選ぶメニュー（欄の「移動」はボタンの上に、右クリックのメニューの「グループへ移す」はそのメニューと同じ場所に開く）
  const moveMenu = useContextMenu({ side: "above", gap: 8 });
  const picked = Object.values(chats)
    .flat()
    .filter((r) => selection.has(r.id));
  // グループへ移せるのは、同じプロジェクトのチャットだけを選んでいるとき
  const moveGroups = canMoveToGroup(picked) ? (groups[picked[0].project_id] ?? []) : null;
  const allArchived = picked.length > 0 && picked.every((r) => r.archived_at);
  // 既読にできるもの（未読の印・残っている失敗）があるか
  const unread = picked.some(canMarkSeen);

  // Esc で選ぶのをやめる（選んでいるときだけ）
  useCommandHandler(selectionClears, () => selection.clear(), selection.ids.size > 0);
  const clearKeyProps = useCommandKeyProps("chatList.clearSelection", { tip: "選ぶのをやめる" });
  // まとめてアーカイブは、利用者が付けたアーカイブのキー（選んでいるチャット全部に効く）と同じ。戻すときはキーを添えない
  const archiveKeyProps = useCommandKeyProps(allArchived ? [] : chatCommands.archive);

  if (picked.length === 0) return null;
  const done = () => selection.clear();
  const topmost = () => topmostChats(picked, chatDropLookup.parentOf);
  const actions = {
    // 戻すときは選んだものをすべて送る（子チャットだけを先にしまっていたものは、親を戻しても戻らないため）
    archive: () => void confirmArchiveChats(allArchived ? picked : topmost()).then((ok) => ok && done()),
    seen: () => void markChatsSeen(picked).then(done),
    remove: () => void confirmDeleteChats(topmost()).then((ok) => ok && done()),
    // 作業中の子チャットは親から外せないので除く（全部がそうなら知らせて移さない）。確かめは、親から外すものがあるときだけ 1 回
    move: async (groupId: number | null) => {
      const v = planGroupDrop(picked, { projectId: picked[0].project_id, groupId, handles: { archived: false, foreign: false, child: true } }, chatDropLookup);
      if (v.kind === "blocked") return void alert("グループへ移せません", v.reason);
      if (v.kind !== "ok") return;
      try {
        // やめた・移せなかったら、選んだまま残す（選び直さずに、もう一度操作できるように）
        if (await dropChatsToGroup(v.plan, { projectId: picked[0].project_id, groupId, groups: moveGroups ?? [], note: v.note })) done();
      } catch (e) {
        void reportFailure("グループを移せませんでした")(e);
      }
    },
  };
  return (
    <>
      <div className="selection-bar" role="toolbar" aria-label="選んだチャットの操作">
        <div className="selection-bar-head">
          <span className="selection-bar-count">{picked.length} 件を選択中</span>
          <button className="link-button selection-bar-clear" onClick={done} {...clearKeyProps}>
            <X size={12} aria-hidden /> 解除
          </button>
        </div>
        <div className="selection-bar-actions">
          <button className="btn" data-size="sm" onClick={actions.archive} {...archiveKeyProps}>
            {allArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />} {allArchived ? "戻す" : "アーカイブ"}
          </button>
          {moveGroups && (
            <button className="btn selection-bar-move" data-size="sm" onClick={moveMenu.toggle}>
              <FolderInput size={13} /> 移動
            </button>
          )}
          <button className="btn" data-size="sm" onClick={actions.seen} disabled={!unread} title={unread ? "未読の印を消す" : "未読のチャットはありません"}>
            <MailOpen size={13} /> 既読
          </button>
          <button className="btn selection-bar-delete" data-size="sm" onClick={actions.remove}>
            <Trash2 size={13} /> 削除
          </button>
        </div>
      </div>
      {moveMenu.menu && moveGroups && (
        <GroupPickMenu
          at={moveMenu.menu.at}
          groups={moveGroups}
          title="移動先のグループ"
          ignore=".selection-bar-move"
          onPick={(groupId) => void actions.move(groupId ?? null)}
          onClose={moveMenu.close}
        />
      )}
      {selection.menuAt && (
        <SelectionMenu
          at={selection.menuAt}
          count={picked.length}
          allArchived={allArchived}
          unread={unread}
          canMove={Boolean(moveGroups)}
          onArchive={actions.archive}
          onMove={() => selection.menuAt && moveMenu.openAt(selection.menuAt)}
          onSeen={actions.seen}
          onDelete={actions.remove}
          onClear={done}
          onClose={selection.closeMenu}
        />
      )}
    </>
  );
}

/** 選んだチャットを右クリックしたときのメニュー（まとめて操作） */
function SelectionMenu({
  at,
  count,
  allArchived,
  unread,
  canMove,
  onArchive,
  onMove,
  onSeen,
  onDelete,
  onClear,
  onClose,
}: {
  at: Placement;
  count: number;
  allArchived: boolean;
  unread: boolean;
  canMove: boolean;
  onArchive: () => void;
  onMove: () => void;
  onSeen: () => void;
  onDelete: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  return (
    <PopupMenu at={at} label={`${count} 件のチャットの操作`} onClose={onClose}>
      <div className="menu-label">{count} 件を選択中</div>
      <MenuItem command={allArchived ? undefined : chatCommands.archive} onSelect={onArchive}>
        {allArchived ? <ArchiveRestore size={14} /> : <Archive size={14} />} {allArchived ? "まとめてアーカイブから戻す" : "まとめてアーカイブ"}
      </MenuItem>
      {canMove && (
        <MenuItem onSelect={onMove}>
          <FolderInput size={14} /> グループへ移す
        </MenuItem>
      )}
      {unread && (
        <MenuItem onSelect={onSeen}>
          <MailOpen size={14} /> まとめて既読にする
        </MenuItem>
      )}
      <MenuItem danger onSelect={onDelete}>
        <Trash2 size={14} /> まとめて削除…
      </MenuItem>
      <div className="menu-separator" role="separator" />
      <MenuItem command="chatList.clearSelection" onSelect={onClear}>
        <X size={14} /> 選ぶのをやめる
      </MenuItem>
    </PopupMenu>
  );
}
