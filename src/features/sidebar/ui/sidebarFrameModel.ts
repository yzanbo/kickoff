// サイドバーの枠（純粋）: プロジェクトをまたぐ並びを決める値を 1 件にまとめる（出し分けの結果と useProjectNav の値から）。
// 描いた直後に店へ置き、キーを押したときに並びを作る関数（rowOrderModel）が、登録先の行の表と一緒に読む
import { foldRule, type RememberedFold } from "@/foundation/ui/hooks/foldRule";
import { projectKey } from "@/features/chatList/ui";
import type { NavLayout, NavView } from "./navLayoutModel";

export interface SidebarFrame {
  /** 出しているページ（プロジェクト）の順 */
  pageIds: readonly number[];
  /** stack = 縦並び（すべてのページを見る）/ slide・rail = スライド（表のページだけを見る。裏のページは inert） */
  layout: NavView["layout"];
  /** スライドの表のページ（縦並び・共通だけは null） */
  tablePage: number | null;
  /** 一覧の上の要対応の出し方（top = 一覧の上・list = 一覧の代わり・null = 出さない） */
  inbox: "top" | "list" | null;
  /** 閉じたプロジェクトも開いて見せる（要対応だけ × プロジェクト別・縦並びの全体の検索） */
  forceOpenProjects: boolean;
}

/** サイドバーを描く前（何も出していない） */
export const NO_FRAME: SidebarFrame = { pageIds: [], layout: "stack", tablePage: null, inbox: null, forceOpenProjects: false };

/** プロジェクトのページのチャット一覧の開閉（プロジェクトのキー p<ID>。初めは開く。縦並びの「すべて閉じる・開く」もこれをそろえる） */
export const projectFold = (projectId: number): RememberedFold => foldRule(projectKey(projectId), true);

/** 出しているページ（shown: 出している並びの ID・common: 共通のページ・table: スライドの表のページ） */
export interface FramePages {
  shown: readonly number[];
  common: number | null;
  table: number | null;
}

/** 出し分けの結果（nav）と出しているページから、枠を作る */
export function sidebarFrame(nav: NavLayout, layout: NavView["layout"], pages: FramePages): SidebarFrame {
  switch (nav.kind) {
    case "commonOnly":
      // 共通のページだけを縦に置き、覚えた開閉のまま（要対応の出し方によらず開いて見せない）
      return { pageIds: pages.common === null ? [] : [pages.common], layout: "stack", tablePage: null, inbox: null, forceOpenProjects: false };
    case "inbox":
      return { pageIds: [], layout, tablePage: null, inbox: nav.groupEmpty ? null : "list", forceOpenProjects: false };
    case "projects":
      return { pageIds: pages.shown, layout, tablePage: layout === "stack" ? null : pages.table, inbox: nav.topInbox === null ? null : "top", forceOpenProjects: nav.forceOpen };
  }
}
