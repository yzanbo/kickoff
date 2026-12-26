import { useState, type CSSProperties, type DragEvent } from "react";
import { progressOf, progressText, type ChatTaskProgress } from "@shared/chat/chatProgress";
import type { Chat, FeedItem } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { draggedIds, openChatMenu, startChatDrag } from "@/features/chatList/ui";
import { ChatCardContent } from "./ChatCard";
import { useCardFields } from "./CardFieldsMenu";
import { ROW_PROGRESS_HOST } from "@/foundation/ui/kit/RowProgress";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { chatItemProps, type ChatSelection } from "@/features/chatList/ui";
import { ChatProgress, useChatStates, type useChatRename } from "@/features/chat/ui";

/** カードの右クリックメニュー（どこに・どのチャットの） */
export const useCardMenu = () => useContextMenu<Chat>();

/** カードに乗せたときの説明（押すと何が起きるか・進み。どちらもなければ付けない）。hook の中に書くと React Compiler が式を扱えず、hook ごと最適化から外れる */
export const cardTitle = (open: string | undefined, progress: ChatTaskProgress | null) =>
  [open, progress && progressText(progress)].filter(Boolean).join("\n") || undefined;

interface Options {
  rename: ReturnType<typeof useChatRename>;
  menu: ReturnType<typeof useCardMenu>;
  /** カードを押したとき（プロジェクトのボードはチャットタブへ移って開く。全プロジェクトのボードはそのプロジェクトへ移って開く） */
  onOpen: (chat: Chat) => void;
  /** 押すと何が起きるかの説明（乗せたときに出す。全プロジェクトのボードの「プロジェクト「○○」で開く」） */
  openTitle?: (chat: Chat) => string | undefined;
  /** ドラッグで移せる並び（グループの列と、プロジェクトのボードのグループ・タスクのレーン）だけ。hint は読み上げの「（ドラッグで…）」 */
  drag?: { hint: string };
  /** ボードごとのカードのクラス（プロジェクト名つきなど。共通の archived の後・selected より前に付く） */
  classFor?: (chat: Chat) => string | false | undefined;
  style?: (chat: Chat) => CSSProperties | undefined;
  /** 全プロジェクトのボードでは、カードにプロジェクト名を出す */
  projectName?: (chat: Chat) => string | undefined;
  /** ⌘ / Shift ＋クリックで選んだカード（サイドバーと同じ決まり。ボードごとに 1 つ） */
  selection?: ChatSelection;
}

/**
 * ボードのカード（ボードの表示）と行（リストの表示）・フィードのカードの描き方（出す項目はボードの操作の行の「表示項目」 useCardFields）。すべてのボードで共通:
 * クリック・Space で開く / Enter で名前を変える / 右クリックでメニュー / ドラッグで移す（drag を渡した並びだけ）/ 名前をその場で変える。
 * どのボードでも、アーカイブ済みのカードは archived（ArchivedFold の中で薄く出す）、カード・行には回答待ちの依頼の数（「回答 n件」）を付ける。
 * ⌘ / Shift ＋クリックで選んだカードは multi-selected で、その 1 つを右クリックすると選んだものすべてのメニュー（openChatMenu。中身もサイドバーと同じ SelectionBar）
 */
export function useBoardCards({ rename, menu, onOpen, openTitle, drag, classFor, style, projectName, selection }: Options) {
  const { pendingCount, stateOf } = useChatStates();
  // 出す項目（ボードの操作の行の「表示項目」。すべてのボードで共通）
  const show = useCardFields();
  // ドラッグしている途中のチャット（薄く出す。選んでいたカードをつかめば選んだものすべて）
  const [dragChats, setDragChats] = useState<readonly number[]>([]);
  // progress: 背景に塗る進み（ボードには親のないチャットだけが並ぶので、チャットに添えたものをそのまま使う。フィードには出さない）
  const cardProps = (chat: Chat, progress: ChatTaskProgress | null = null) => ({
    ...chatItemProps(chat, {
      as: { button: true, dragHint: drag?.hint, progress },
      open: () => onOpen(chat),
      pick: selection && ((e) => selection.click(e, chat.id)),
      selected: selection?.ids,
      rename: () => rename.start(chat),
      menu: (at) => openChatMenu(selection, chat.id, at, () => menu.openAt(at, chat)),
      drag: drag && {
        // 選んでいるカードをつかめば、選んだものすべてを運ぶ。薄く出す（data-drag-source）のは、ドラッグの絵を写したあと
        start: (e: DragEvent) => {
          const ids = draggedIds(chat.id, selection?.ids);
          startChatDrag(e, ids, { after: () => setDragChats(ids), done: () => setDragChats([]) });
        },
      },
      editing: Boolean(rename.editorFor(chat)),
    }),
    title: cardTitle(openTitle?.(chat), progress),
    style: style?.(chat),
    "data-drag-source": dragChats.includes(chat.id) ? "" : undefined,
  });
  const cardClass = (chat: Chat) => cx(chat.archived_at && "archived", classFor?.(chat), selection?.has(chat.id) && "multi-selected");
  return {
    cardProps,
    cardClass,
    /** ボードのカード */
    card: (chat: Chat) => {
      const progress = progressOf(chat);
      return (
        <article key={chat.id} className={cx("board-card", progress && ROW_PROGRESS_HOST, cardClass(chat))} {...cardProps(chat, progress)}>
          <ChatCardContent layout="card" chat={chat} state={stateOf(chat)} projectName={projectName?.(chat)} pending={pendingCount(chat.id)} rename={rename.editorFor(chat)} show={show} />
          <ChatProgress progress={progress} />
        </article>
      );
    },
    /** リストの行 */
    row: (chat: Chat) => {
      const progress = progressOf(chat);
      return (
        <div key={chat.id} className={cx("list-row", progress && ROW_PROGRESS_HOST, cardClass(chat))} {...cardProps(chat, progress)}>
          <ChatCardContent layout="row" chat={chat} state={stateOf(chat)} projectName={projectName?.(chat)} pending={pendingCount(chat.id)} rename={rename.editorFor(chat)} show={show} />
          <ChatProgress progress={progress} />
        </div>
      );
    },
    /** フィードのカード（チャットの最新の返答。全プロジェクトのボードだけ） */
    feedCard: (chat: Chat, item: FeedItem) => (
      <article key={chat.id} className={cx("board-card feed-card", cardClass(chat))} {...cardProps(chat)}>
        <ChatCardContent layout="feed" chat={chat} item={item} state={stateOf(chat)} projectName={projectName?.(chat) ?? ""} rename={rename.editorFor(chat)} show={show} />
      </article>
    ),
  };
}
