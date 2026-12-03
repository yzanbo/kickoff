import { Ellipsis, FileDiff, MessageSquare, MessagesSquare, Trash2 } from "lucide-react";
import type { Chat } from "@shared/chat/types";
import type { WorkplaceChanges } from "@shared/worktrees/types";
import { cx } from "@/foundation/ui/lib/cx";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { Tag } from "@/foundation/ui/kit/Tag";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { WorktreeChip } from "@/foundation/ui/workplace/WorktreeChip";
import { chatTitle, openChat } from "@/features/chat/ui";
import { CHANGE_COUNT_TIPS, countParts, isSelectedWorkplace, shownCounts, type ChangeCountKind } from "./allChangesModel";
import type { AllChangesPageState } from "./useAllChangesPage";

/** 数のバッジの並び（変更・未プッシュ・消すと失う。0 のものは出さない。説明は乗せたとき） */
export function CountTags({ counts }: { counts: Record<ChangeCountKind, number> }) {
  const parts = countParts(counts);
  if (parts.length === 0) return null;
  return (
    <span className="all-changes-counts">
      {parts.map((p) => (
        <Tag key={p.kind} look="outline" className="all-changes-count" data-kind={p.kind} data-tip={CHANGE_COUNT_TIPS[p.kind]}>
          {p.text}
        </Tag>
      ))}
    </span>
  );
}

/** つながるチャットの印（その作業場所で動くチャット。押すといちばん最近動いたチャットを開く。ほかは行の「…」から） */
export function WorkplaceChats({ chats }: { chats: Chat[] }) {
  if (chats.length === 0) return null;
  const [latest] = chats;
  return (
    <button
      type="button"
      className="all-changes-chats tag"
      data-look="outline"
      data-tip={`この作業場所で動くチャット: ${chats.map((c) => chatTitle(c.title)).join("、")}（押すと「${chatTitle(latest.title)}」を開く）`}
      onClick={() => openChat(latest)}
    >
      <MessagesSquare size={12} aria-hidden />
      {chats.length > 1 ? chats.length : "チャット"}
    </button>
  );
}

/**
 * 作業場所 1 行（作業場所のチップ・数のバッジ・つながるチャット・「…」）。押すと右にその作業場所の変更を開く。
 * 「…」と右クリックに、変更を開く・チャットを開く・ワークツリーを消す（本体は消せない）
 */
export function WorkplaceRow({ t, projectId, w }: { t: AllChangesPageState; projectId: number; w: WorkplaceChanges }) {
  const menu = useContextMenu();
  const selected = isSelectedWorkplace(t.selected, projectId, w.worktree);
  const chats = t.chatsOf(projectId, w.worktree);
  const open = () => t.select({ projectId, worktree: w.worktree });
  return (
    <div className="all-changes-row-wrap" onContextMenu={(e) => menu.open(e)}>
      <button type="button" className={cx("all-changes-row", selected && "selected")} aria-current={selected || undefined} onClick={open}>
        <WorktreeChip chat={{ project_id: projectId, worktree_path: w.worktree, branch: w.branch }} markIconOnly />
        {w.missing && <span className="muted small">フォルダなし</span>}
        <CountTags counts={shownCounts(w)} />
      </button>
      <span className="all-changes-row-actions">
        <WorkplaceChats chats={chats} />
        <IconButton icon={Ellipsis} iconSize={14} label="作業場所の操作" className="all-changes-more" onClick={(e) => menu.toggle(e)} />
      </span>
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="作業場所の操作" ignore=".all-changes-more" onClose={menu.close}>
          <MenuItem onSelect={open}>
            <FileDiff size={14} aria-hidden /> 変更を開く
          </MenuItem>
          {chats.map((c) => (
            <MenuItem key={c.id} onSelect={() => openChat(c)}>
              <MessageSquare size={14} aria-hidden /> 「{chatTitle(c.title)}」を開く
            </MenuItem>
          ))}
          {w.worktree !== null && (
            <>
              <div className="menu-separator" role="separator" />
              <MenuItem danger onSelect={() => void t.removeWorktree(projectId, w)}>
                <Trash2 size={14} aria-hidden /> ワークツリーを消す…
              </MenuItem>
            </>
          )}
        </PopupMenu>
      )}
    </div>
  );
}
