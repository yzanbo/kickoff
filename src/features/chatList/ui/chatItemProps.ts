import type { DragEvent, KeyboardEvent, MouseEvent } from "react";
import { chatLabelText } from "@shared/chat/chatLabel";
import type { Chat } from "@shared/chat/types";
import type { Placement } from "@/foundation/ui/lib/floating";
import { matchKeyOf } from "@/foundation/ui/commands";
import { itemKeys } from "@/foundation/ui/kit/keys";
import { chatCommandOf, knownChat, runChatCommand } from "@/features/chat/ui";

export interface ChatItemOptions {
  open(): void;
  /** 名前を変え始める（ピントがあるときの名前を変えるキー itemKeys.rename・リンクの行のダブルクリック） */
  rename(): void;
  menu(at: Placement): void;
  /** クリック（⌘ / Shift なら選んで true = 開かない。修飾キーがなければ選んだものを外して false） */
  pick?(e: MouseEvent): boolean;
  /** 選んでいるチャット（サイドバー・ボード）。アーカイブするキーは、選んでいれば選んだチャット全部に効かせる（既読と未読の ⌘⇧U と同じ） */
  selected?: ReadonlySet<number>;
  /** ドラッグで移せるときだけ（ボードの状態の列は AI の状態で決まるので動かさない） */
  drag?: { start(e: DragEvent): void; end?(): void };
  /** 名前をその場で変えている途中（ドラッグしない） */
  editing?: boolean;
  /**
   * 描く要素: link = サイドバーの行（<a>。押したときの移動を止め、ダブルクリックでも名前を変える）/
   * button = ボードのカード・リストの行（role="button"・Tab で移れる・読み上げの説明。dragHint はその「（ドラッグで…）」）
   */
  as: { link: true } | { button: true; dragHint?: string };
}

/**
 * チャットの行とカードの同じ操作（サイドバー・ボード）: クリック・Space = 開く / ⌘ / Shift ＋クリック = 選ぶ（開かない）/ Enter = 名前を変え始める（Finder と同じ）/
 * 右クリック = メニュー / ドラッグ = 移す。中のボタンを押したとき・中の入力欄のキーでは開かない。
 * Space・Enter は既定のキーで、一覧の物と同じ itemKeys（開く item.open・名前を変える item.rename）を読む。
 * 利用者がキーを付けたチャットの操作（子チャットを作成・名前を変更・アーカイブ。chat の chatCommands）は、いま見ているチャットでなくこのチャットに効かせる
 */
export function chatItemProps(chat: Chat, { open, rename, menu, pick, selected, drag, editing = false, as }: ChatItemOptions) {
  const link = "link" in as;
  return {
    ...("button" in as && {
      role: "button",
      tabIndex: 0,
      // 読み上げの名前も、カードに見える名前と同じくタスクの番号と状態を添える
      "aria-label": `チャット「${chatLabelText(chat, "ui")}」を開く${as.dragHint ? `（${as.dragHint}）` : ""}`,
    }),
    // 確かめ用のスクリプト（scripts/e2e・scripts/perf）が、行とカードを数え、並びを読む印（画面の部品は DOM でなくモデルの並びを読む）
    "data-chat-id": chat.id,
    // 乗せて少し待ったら先読みする（chat の hoverPrefetch）
    "data-prefetch-chat": chat.id,
    draggable: Boolean(drag) && !editing,
    onDragStart: drag?.start,
    onDragEnd: drag?.end,
    ...(link && {
      onDoubleClick: (e: MouseEvent) => {
        e.preventDefault();
        rename();
      },
    }),
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      menu({ x: e.clientX, y: e.clientY });
    },
    onClick: (e: MouseEvent) => {
      if (link) e.preventDefault();
      if ((e.target as HTMLElement).closest("button")) return;
      if (!pick?.(e)) open();
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      if (matchKeyOf(e, itemKeys.rename)) {
        e.preventDefault();
        rename();
      } else if (matchKeyOf(e, itemKeys.open)) {
        e.preventDefault();
        open();
      } else {
        const action = chatCommandOf(e);
        if (action === null) return;
        // どこでも効くキーとしては走らせない（殻は先に受けたキーを見ない）
        e.preventDefault();
        const bulk = selected && selected.size > 0 ? [...selected].flatMap((id) => knownChat(id) ?? []) : undefined;
        runChatCommand(action, chat, { rename, bulk });
      }
    },
  };
}
