import type { DragEvent, KeyboardEvent, MouseEvent } from "react";
import { chatLabelText } from "@shared/chat/chatLabel";
import { progressText, type ChatTaskProgress } from "@shared/chat/chatProgress";
import type { Chat } from "@shared/chat/types";
import type { Placement } from "@/foundation/ui/lib/floating";
import { matchKeyOf } from "@/foundation/ui/commands";
import { itemKeys } from "@/foundation/ui/kit/keys";
import { chatCommandOf, knownChat, runChatCommand } from "@/features/chat/ui";
import { selectionSettles } from "./selection/selectionClears";

interface ItemActions {
  open(): void;
  /** 名前を変え始める（ピントがあるときの名前を変えるキー itemKeys.rename・行のダブルクリック） */
  rename(): void;
  /** クリック（⌘ / Shift なら選んで true = 開かない。修飾キーがなければ選んだものを外して false） */
  pick?(e: MouseEvent): boolean;
}

/**
 * 一覧の行とカードの同じ操作のうち、チャットによらないもの（送る前の新しいチャットの行とカードも、これをそのまま付ける）: クリック・Space = 開く /
 * Enter = 名前を変え始める（Finder と同じ）/ 行（row）はダブルクリックでも名前を変え始める。
 * 中のボタンを押したとき・中の入力欄のキーでは開かない（行やカードそのものがボタンなら、それを押すと開く）。
 * Space・Enter は既定のキーで、一覧の物と同じ itemKeys（開く item.open・名前を変える item.rename）を読む。otherKey はそのほかのキー
 */
export function itemProps({ open, rename, pick, row = false, otherKey }: ItemActions & { row?: boolean; otherKey?(e: KeyboardEvent<HTMLElement>): void }) {
  return {
    ...(row && {
      onDoubleClick: (e: MouseEvent) => {
        e.preventDefault();
        rename();
      },
    }),
    onClick: (e: MouseEvent) => {
      const button = (e.target as HTMLElement).closest("button");
      if (button && button !== e.currentTarget) return;
      if (!pick?.(e)) open();
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      const run = matchKeyOf(e, itemKeys.rename) ? rename : matchKeyOf(e, itemKeys.open) ? open : null;
      if (!run) return otherKey?.(e);
      e.preventDefault();
      run();
    },
  };
}

export interface ChatItemOptions extends ItemActions {
  menu(at: Placement): void;
  /** 選んでいるチャット（サイドバー・ボード）。アーカイブするキーは、選んでいれば選んだチャット全部に効かせる（既読と未読の ⌘⇧U と同じ） */
  selected?: ReadonlySet<number>;
  /** ドラッグで移せるときだけ（ボードの状態の列は AI の状態で決まるので動かさない） */
  drag?: { start(e: DragEvent): void };
  /** 名前をその場で変えている途中（ドラッグしない） */
  editing?: boolean;
  /**
   * 描く要素: link = サイドバーの行（<a>。押したときの移動を止め、ダブルクリックでも名前を変える）/
   * button = ボードのカード・リストの行（role="button"・Tab で移れる・読み上げの説明。dragHint はその「（ドラッグで…）」、
   * progress は背景に塗っている進み（名前 aria-label があると中の文は読まれないので、名前の後ろに足す））
   */
  as: { link: true } | { button: true; dragHint?: string; progress?: ChatTaskProgress | null };
}

/**
 * チャットの行とカードの同じ操作（サイドバー・ボード）: 開く・名前を変え始める（itemProps）/ ⌘ / Shift ＋クリック = 選ぶ（開かない）/
 * 右クリック = メニュー / ドラッグ = 移す。
 * 利用者がキーを付けたチャットの操作（子チャットを作成・名前を変更・アーカイブ。chat の chatCommands）は、いま見ているチャットでなくこのチャットに効かせる
 */
export function chatItemProps(chat: Chat, { open, rename, menu, pick, selected, drag, editing = false, as }: ChatItemOptions) {
  const link = "link" in as;
  const item = itemProps({
    open,
    rename,
    pick,
    row: link,
    otherKey: (e) => {
      const action = chatCommandOf(e);
      if (action === null) return;
      // どこでも効くキーとしては走らせない（殻は先に受けたキーを見ない）
      e.preventDefault();
      const bulk = selected && selected.size > 0 ? [...selected].flatMap((id) => knownChat(id) ?? []) : undefined;
      // 済んだものは、下の欄のボタンでしまったときと同じく、選んだものから外す
      runChatCommand(action, chat, { rename, bulk, onSettled: bulk && ((done) => void selectionSettles.run(done.map((c) => c.id))) });
    },
  });
  return {
    ...("button" in as && {
      role: "button",
      tabIndex: 0,
      // 読み上げの名前も、カードに見える名前と同じくタスクの番号と状態を添える
      "aria-label": `チャット「${chatLabelText(chat, "ui")}」を開く${as.dragHint ? `（${as.dragHint}）` : ""}${as.progress ? `・${progressText(as.progress)}` : ""}`,
    }),
    // 確かめ用のスクリプト（scripts/e2e・scripts/perf）が、行とカードを数え、並びを読む印（画面の部品は DOM でなくモデルの並びを読む）
    "data-chat-id": chat.id,
    // 乗せて少し待ったら先読みする（chat の hoverPrefetch）
    "data-prefetch-chat": chat.id,
    draggable: Boolean(drag) && !editing,
    onDragStart: drag?.start,
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      menu({ x: e.clientX, y: e.clientY });
    },
    ...item,
    onClick: (e: MouseEvent) => {
      if (link) e.preventDefault();
      item.onClick(e);
    },
  };
}
