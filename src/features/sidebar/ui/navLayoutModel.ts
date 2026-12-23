// サイドバーの出し分け（純粋）: 見え方と並びの様子から、ProjectNav・ProjectList が描き分ける形を決める
import type { SidebarViewState } from "./viewSettings";

/** 出し分けに効く見え方（ビューの 4 項目） */
export type NavView = Pick<SidebarViewState, "layout" | "waitingOn" | "waitingScope" | "waitingOrder">;

/** 並びの様子（useProjectNav の値から hook が数える） */
export interface NavFacts {
  /** 利用者のプロジェクトがあるか（しまったものも数える。共通だけなら false） */
  userProjects: boolean;
  /** グループで絞り込んでいるか */
  groupActive: boolean;
  /** グループで絞ったしまっていない並び（visible）に、利用者のプロジェクトがあるか */
  visibleUser: boolean;
  /** 出している並び（ordered。しまったものを出す・要対応・全体の検索でも絞ったあと）に、利用者のプロジェクトがあるか */
  orderedUser: boolean;
  /** 出している並びの数 */
  shownCount: number;
  /** しまったプロジェクトの数（グループで絞ったあと） */
  archivedCount: number;
  /** 縦並びのすべてのプロジェクトをまたぐ検索の語（空 = 検索しない。スライドでは検索しないので空） */
  searchKeyword: string;
}

/** 一覧の代わり・上に出す要対応の並べ方 */
type InboxOrder = SidebarViewState["waitingOrder"];

/** 描き分ける形 */
export type NavLayout =
  /** 利用者のプロジェクトがない: 共通のページ（覚えた開閉のまま。要対応の出し方によらず開いて見せない）と「プロジェクトがまだありません」の案内 */
  | { kind: "commonOnly" }
  /** 要対応だけ × 状態順: プロジェクトの一覧の代わりに、待っているチャットをプロジェクトをまたいで並べる（groupEmpty ならグループに合うものがない案内だけ） */
  | { kind: "inbox"; groupEmpty: boolean }
  | {
      kind: "projects";
      /** 一覧の上の要対応の並べ方（null = 出さない） */
      topInbox: InboxOrder | null;
      /** しまったプロジェクトのまとまりの見出し（縦並びだけ。要対応でプロジェクトを絞っている間は隠す） */
      archivedHead: boolean;
      /** 一覧の代わりの知らせ（group = グループに合うプロジェクトがない・waiting = 要対応のチャットがない） */
      notice: "group" | "waiting" | null;
      /** 全体の検索に一致するチャットがない（縦並びだけ） */
      searchEmpty: boolean;
      /** 閉じたプロジェクトも開いて見せる（要対応だけ × プロジェクト別・縦並びの全体の検索） */
      forceOpen: boolean;
    };

/** 要対応でプロジェクトを絞るか（要対応だけ × プロジェクト別。要対応のチャットか下書きがあるプロジェクトだけを並べ、一覧も開いて見せる） */
export const filtersByWaiting = (v: NavView): boolean => v.waitingOn && v.waitingScope === "only" && v.waitingOrder === "project";

export function navLayout(v: NavView, f: NavFacts): NavLayout {
  // 共通だけのときは、要対応の出し方によらず共通のページと案内（すぐ共通で相談を始められるように）
  if (!f.userProjects) return { kind: "commonOnly" };
  // グループで絞り込んで、合うプロジェクトがひとつもない（要対応より先に知らせる。共通はグループによらず残るので数えない）
  const groupEmpty = f.groupActive && !f.visibleUser && !f.orderedUser;
  if (v.waitingOn && v.waitingScope === "only" && v.waitingOrder === "status") return { kind: "inbox", groupEmpty };
  const byWaiting = filtersByWaiting(v);
  const stack = v.layout === "stack";
  return {
    kind: "projects",
    topInbox: v.waitingOn && v.waitingScope === "top" && !groupEmpty ? v.waitingOrder : null,
    archivedHead: stack && f.archivedCount > 0 && !byWaiting,
    notice: groupEmpty ? "group" : byWaiting && f.shownCount === 0 ? "waiting" : null,
    searchEmpty: stack && f.searchKeyword !== "" && f.shownCount === 0,
    forceOpen: byWaiting || (stack && f.searchKeyword !== ""),
  };
}
