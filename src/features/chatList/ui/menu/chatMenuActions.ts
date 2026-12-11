// チャットの右クリック（サイドバーの行・ボードのカード・パネルのタブで共通の ChatMenuItems）に上の機能が足す項目の拡張点。
// tasks が ui/contributes.ts で登録し（タスクにつなぐ・つなぎ替える・外す）、app/renderer/registry.ts が入れる
import type { Chat } from "@shared/chat/types";
import { definePoint, type LazyPart } from "@/foundation/ui/points";

/**
 * 右クリックした場所（サイドバーの行・ボードのカード・パネルのタブ）。上の機能が場所で項目を出し分ける
 * （tasks はパネルのタブにタスクの項目を出さない。タブのチャットはチャットの中で AI に頼んでつなぐため）
 */
const CHAT_MENU_PLACES = ["sidebar", "board", "tab"] as const;
export type ChatMenuPlace = (typeof CHAT_MENU_PLACES)[number];

/** 項目の部品に渡すもの（onClose はメニューを閉じる。横に開く一覧から選んだときにも呼ぶ。失敗は onError でお知らせに） */
export interface ChatMenuActionProps {
  chat: Chat;
  place: ChatMenuPlace;
  onClose: () => void;
  onError: (message: string) => void;
}

export interface ChatMenuAction {
  id: string;
  order: number;
  Items: LazyPart<ChatMenuActionProps>;
}

/** 上の機能の項目（order の順。「移す」の組の後ろに並べる） */
export const chatMenuActions = definePoint<ChatMenuAction>("chatMenuActions", { key: (a) => a.id, order: (a, b) => a.order - b.order });

/** 項目の部品を先に読む（右クリックで読み込みを待たずに出す。何度呼んでも 1 回） */
export function preloadChatMenuActions(): void {
  for (const a of chatMenuActions.items()) void a.Items.preload();
}
