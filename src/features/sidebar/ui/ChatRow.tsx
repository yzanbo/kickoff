import "./ChatRow.css";
import { Ellipsis } from "lucide-react";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { ReactNode } from "react";
import { chatLabelText } from "@shared/chat/chatLabel";
import { progressText } from "@shared/chat/chatProgress";
import { busyWithUnread, showsBold } from "@shared/chat/state";
import type { AgentState } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { chatRowClass, showsPinned } from "./chatRowClass";
import { anchorPlacement, type Placement } from "@/foundation/ui/lib/floating";
import { draggedIds, markAt, openChatMenu, startChatDrag, useTargetMark } from "@/features/chatList/ui";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { href } from "@/foundation/ui/navigation/router";
import { chatItemProps } from "@/features/chatList/ui";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { dragAttrs } from "@/foundation/ui/kit/drag/dragAttrs";
import { ROW_PROGRESS_HOST } from "@/foundation/ui/kit/RowProgress";
import { useRenameFocus } from "@/foundation/ui/kit/useRenameFocus";
import { WorktreeChip } from "@/foundation/ui/workplace/WorktreeChip";
import type { RowReorderProps } from "./useChatRowReorder";
import { ChatLabel, ChatProgress, ChatTitleInput, StatusSlot, TaskWaitMark, chatTitleEditor } from "@/features/chat/ui";
import { useCell } from "@/foundation/ui/store/cell";
import { GroupChip } from "@/features/groups/ui";
import { ProjectMark } from "@/features/projects/ui";
import { ChildDepthMark } from "@/features/childChats/ui";
import { ChatRowFace, ChatRowTime } from "./ChatRowFace";
import { useSidebarSelection } from "./sidebarSelection";
import type { RowEntry } from "./rowTableModel";
import { renamingRow, rowMenu } from "./sidebarStores";

/**
 * サイドバーのチャットの行（押すと右のパネルで開く・⌘ / Shift を押しながらで複数選ぶ・ダブルクリックで名前を変える・ドラッグでグループへ移す・
 * 右クリックか、乗せると右端に出る「…」でメニュー（複数選んでいればまとめて操作））。行の表の 1 行（row）を描き、行の要素に行のキー（data-row-key）を付ける。
 * 名前を変えている行・メニューを開いた行はサイドバーの店（sidebarStores）が 1 つだけ持ち、行は自分のキーかだけを読む
 */
export function ChatRow({
  row,
  state,
  active,
  after,
  onOpen,
  reorder,
}: {
  /** 行の表の 1 行（チャット・隠す項目・子のバッジ・プロジェクトの印） */
  row: RowEntry;
  state: AgentState;
  active: boolean;
  /** 行の下に添えるもの（子チャットの開閉。ChildChatRows） */
  after?: ReactNode;
  /** 押したときの開き方（省けばプロジェクトのチャットのパネルで開く。子チャットは別ウィンドウ） */
  onOpen?: () => void;
  /** ドラッグでの手動の並べ替え・子にする落とし先（行の li に付ける。useChatRowReorder） */
  reorder?: RowReorderProps;
}) {
  // 見出しと同じことを言うので出さない項目（グループ・作業場所は 2 行目のチップ、タスクは名前の番号と状態）・子のバッジ（「子」「孫」）・
  // プロジェクトをまたぐ一覧（要対応のまとまり）でどのプロジェクトのチャットかの印は、行の表が決める
  const { chat, hide, childMark, project, progress } = row;
  // hooks は、下の早い return（名前の変更中）より前に呼ぶ
  const selection = useSidebarSelection();
  // 並べ替えの線・子にする枠（この行の分だけを読む。落とし先でない行は読まない）
  const drop = markAt(useTargetMark(reorder ? row.key : undefined));
  // 名前をその場で変えているか・この行のメニューを開いているか（「…」を出したままにし、もう一度押すと閉じる）
  const renaming = useCell(renamingRow, (key) => key === row.key);
  const menuOpen = useCell(rowMenu, (menu) => menu?.key === row.key);
  const selected = selection?.has(chat.id) ?? false;
  // 複数選んでいる間は、選んだものだけを選択の地にする（開いているチャットを ⌘ で外したら、Finder と同じく地も消す。どちらも同じ選択の重ね）
  const picking = (selection?.ids.size ?? 0) > 0;
  const highlighted = active && (!picking || selected);
  // 作業中のまま、まだ見ていない返答がある（印に未読の点を重ねる）
  const busyUnread = busyWithUnread(chat, state);
  const pinned = showsPinned(chat);
  const mark = <StatusSlot state={state} unread={busyUnread} />;
  // 完了待ちを出すタスク。タスク別の見出しの下では見出しに、子チャットは開いたときの見出しに出すので、行には出さない
  const waiter = hide === "task" || chat.parent_chat_id !== null ? null : chat.task;
  // 名前を変え終えたら、ピントをこの行に戻す（続けて ↑↓ で移れるように。変えている間は、リンクを別の要素に替える）
  const link = useRenameFocus<HTMLAnchorElement>(renaming);
  if (renaming) {
    // 押しても開かず、ドラッグもしない（入力欄の文字を選べるように）。行の下の子の行（after）は、名前を変えている間も出したままにする
    // （隠すと、子と孫の行が一覧からも ↑↓・範囲の並びからも消え、終えると戻って一覧が上下に動く）。終えたら、まだこの行なら名前を変えている行をなくす
    const editor = chatTitleEditor(chat, () => renamingRow.set((key) => (key === row.key ? null : key)));
    return (
      <li className="chat-row-item" data-row-key={row.key}>
        <div className={cx(chatRowClass({ pinned, active, renaming: true }), progress && ROW_PROGRESS_HOST)}>
          <ChatRowFace mark={mark} editor={<ChatTitleInput chat={chat} editor={editor} />} />
          <ChatProgress progress={progress} />
        </div>
        {after}
      </li>
    );
  }
  // 開く（開いているチャットをもう一度押したときも、閉じたパネルを開き直す）
  const open = () => (onOpen ? onOpen() : openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id }));
  // 選んでいるいくつかの 1 つなら、まとめて操作するメニュー
  const openMenuAt = (at: Placement) => openChatMenu(selection, chat.id, at, () => rowMenu.set({ key: row.key, chat, at }));
  return (
    <li className="chat-row-item" data-row-key={row.key} {...dragAttrs(drop)} ref={reorder?.ref}>
      <a
        ref={link}
        className={cx(chatRowClass({ pinned, active: highlighted, archived: Boolean(chat.archived_at), selected, bold: showsBold(state, chat.unread) }), progress && ROW_PROGRESS_HOST)}
        aria-selected={picking ? selected : undefined}
        href={href({ name: "chat", projectId: chat.project_id, chatId: chat.id })}
        title={`${chatLabelText(chat, "ui")}（${project ? `${project.name}・` : ""}${STATE_LOOKS[state].label}${busyUnread ? "・未読あり" : ""}）${progress ? `\n${progressText(progress)}` : ""}`}
        // 押すと開く・⌘ / Shift で選ぶ（開かない）・ダブルクリックか Enter で名前の変更・Space で開く・ドラッグでグループへ（chatList の chatItemProps）
        {...chatItemProps(chat, {
          open,
          rename: () => renamingRow.set(row.key),
          menu: openMenuAt,
          pick: selection ? (e) => selection.click(e, chat.id, row.key) : undefined,
          selected: selection?.ids,
          // 選んでいる行をつかめば、選んだものすべてを運ぶ（ほかの行なら、その 1 つ）
          drag: { start: (e) => startChatDrag(e, draggedIds(chat.id, selection?.ids)) },
          as: { link: true },
        })}
      >
        <ChatRowFace
          mark={mark}
          lead={
            <>
              {project && <ProjectMark project={project} className="chat-row-project" />}
              {childMark && <ChildDepthMark chat={chat} />}
            </>
          }
          title={<ChatLabel chat={chat} withTask={hide !== "task"} />}
          // 1 行で出すときの完了待ち（砂時計だけ。2 行のときは CSS で隠し、2 行目の文で見せる）
          after={<TaskWaitMark task={waiter} look="icon" className="chat-row-wait-icon" />}
          pinned={pinned}
          time={<ChatRowTime chat={chat} state={state} />}
          // 2 行目: 完了待ち・グループ・作業場所（ブランチ）（まとまりの見出しと重なるチップは hide で隠し、チップがなければ行ごと出さない）
          meta={
            <span className="chat-row-meta">
              <TaskWaitMark task={waiter} look="text" className="chat-row-wait" />
              {hide !== "group" && <GroupChip chat={chat} />}
              {hide !== "worktree" && <WorktreeChip chat={chat} markIconOnly />}
            </span>
          }
        />
        <ChatProgress progress={progress} />
      </a>
      {/* 乗せたとき・メニューを開いている間だけ出す「…」（時刻の上に重ねる）。行の中のリンクと分けて置く */}
      <span className={cx("chat-row-actions", menuOpen && "open")}>
        <IconButton
          size="sm"
          icon={Ellipsis}
          iconSize={14}
          label="メニュー"
          title="メニュー（右クリックでも開く）"
          className="chat-row-more"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(e) => {
            if (menuOpen) return rowMenu.set(null);
            // メニューの右端を、ボタンの右端にそろえて下に出す
            openMenuAt(anchorPlacement(e.currentTarget, { align: "end" }));
          }}
        />
      </span>
      {after}
    </li>
  );
}
