// チャットの右の欄の「＋ ▾」の拡張点 chatSideAdds: 新しい子チャット・子チャット・サブエージェントの後ろに出す、プロジェクトの画面の代わりの一覧
// （ノートの最近）を持ち主の機能が登録する（agents/AgentPanelAdds.tsx が読む）。名前・アイコン・並びは画面の表（projectViews）から。
// ほかのプロジェクトの画面はツールパネル（別ウィンドウにも出せる）で開くので出さない（右の欄はそのチャットのもの。メインのウィンドウと別ウィンドウで同じ）
import type { ComponentType } from "react";
import type { Chat } from "@shared/chat/types";
import { definePoint } from "@/foundation/ui/points";

/** 項目に渡すもの */
export interface ChatSideAddProps {
  /** 右の欄のチャット */
  chat: Chat;
  /** 右の欄の欄のキー */
  panelKey: string;
}

export interface ChatSideAdd {
  /** 代わりに出すプロジェクトの画面の名前 */
  view: string;
  /** 横に開く一覧 */
  Submenu: ComponentType<ChatSideAddProps>;
}

export const chatSideAdds = definePoint<ChatSideAdd>("chatSideAdds", { key: (a) => a.view });
