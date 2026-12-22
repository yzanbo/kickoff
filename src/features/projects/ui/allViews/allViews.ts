// 「全」の画面の表（拡張点 allViews）: どのプロジェクトのものもまとめて見る、プロジェクトの外の真ん中の画面（全プロジェクト・全ノート・全 GitHub・全 Docker・全変更・全 DB）。
// 持ち主の機能が ui/contributes.ts で allViewContributions を出し、真ん中（AllViewHost）・左のサイドバーの上の行・⌘K・URL の #/<id>（registry.ts の configureRouter）が同じ表を引く
import type { LucideIcon } from "lucide-react";
import { createContext, useContext, type ComponentType } from "react";
import { commands } from "@/foundation/ui/commands";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { afterName } from "@/foundation/ui/lib/format";
import { navigate, routeLeaveGuards, type AllViewId, type Route } from "@/foundation/ui/navigation/router";
import { definePoint } from "@/foundation/ui/points";
import { leaveAllView } from "./allViewLeave";

export interface AllViewDef {
  /** URL の画面の名前（#/<id>。初めの画面は #/）・左のサイドバーに表示するかの覚えのキー */
  id: AllViewId;
  /** 呼び名（左のサイドバーの行・表示の切り替えのチェック・⌘K の「〜を開く」・画面の見出し） */
  label: string;
  icon: LucideIcon;
  /** 呼び名の読み（ひらがなとローマ字 1 語ずつ。⌘K の「〜を開く」は、後ろに「をひらく」を足した名前全体の読みでも探す。変換前の読みを最後まで打っても出るように） */
  reading: readonly [kana: string, romaji: string];
  /** 名前のほかの言い方（読み・ローマ字・英語。⌘K の「〜を開く」で探す言葉。「ぜん」「all」はどれにも足す） */
  words?: readonly string[];
  /** 左のサイドバーの上の行の並び（小さいほど上） */
  order: number;
  /** 覚えがないとき、左のサイドバーに行を出すか（サイドバーの上の段の右クリック・設定の「表示」で変える） */
  defaultShown: boolean;
  /** 左のサイドバーの行は持ち主が自分で出す（あるときだけ出す行。並びにも、表示の切り替えの候補にも入れない） */
  ownRow?: boolean;
  /** この Mac のアプリの中だけ（ブラウザ・スマホでは表示の設定によらず行を出さず、⌘K にも出さない） */
  desktopOnly?: boolean;
  /**
   * 中の部品が書きかけ（ノート・DB の表の変更）を未保存の登録簿に出すときの置き場所の名前。
   * 渡せば AllViewPage が中身に UnsavedSurfaceContext で配り、ほかの画面へ移る前に聞く（allViewLeave.ts）
   */
  unsavedSurface?: string;
  /** 中身（真ん中に描く。初めの画面のほかは lazyPart で包む） */
  Page: ComponentType;
}

export const allViews = definePoint<AllViewDef>("allViews", { key: (v) => v.id, order: (a, b) => a.order - b.order });

/** 全プロジェクト（board が登録する初めの画面。URL は #/）の画面 */
export const ALL_PROJECTS_ROUTE = { name: "allView", id: "projects" } as const satisfies Route;

/** このウィンドウで使える画面か（この Mac のアプリの外では desktopOnly を出さない） */
export const canShowAllView = (v: AllViewDef): boolean => !v.desktopOnly || inDesktopApp();

/** このウィンドウで使える画面（並びの順） */
export const availableAllViews = (): AllViewDef[] => allViews.items().filter(canShowAllView);

/** URL の画面の名前から出す画面（知らない名前・このウィンドウで使えない画面は先頭 = 全プロジェクト） */
export function resolveAllView(id: AllViewId): AllViewDef | undefined {
  const views = availableAllViews();
  return views.find((v) => v.id === id) ?? views[0];
}

/** いま真ん中に描いている「全」の画面（AllViewHost が入れる。見出しの名前とアイコン・書きかけの置き場所は AllViewPage がここから読む） */
export const AllViewContext = createContext<AllViewDef | null>(null);

/** いまの「全」の画面（AllViewHost の外で描くのは組み立ての誤りなので投げる） */
export function useAllView(): AllViewDef {
  const view = useContext(AllViewContext);
  if (!view) throw new Error("「全」の画面の部品を AllViewHost の外で描いた");
  return view;
}

/** 「〜を開く」の項目の id（キーを覚える鍵なので、画面の名前から作る。左のサイドバーの行も、この項目のキーを出す） */
export const allViewCommandId = (id: AllViewId): string => `allViews.${id}`;

/** 「全」の画面のどれにも足す探す言葉 */
const ALL_WORDS = ["ぜん", "zen", "すべて", "subete", "all"];

/** 画面を表に入れ、⌘K の「〜を開く」も足す（左のサイドバーで隠した画面も開けるように。別ウィンドウで付けたキーを押したら本体で開く）。書きかけを持つ画面は、離れる前の確かめも */
export const allViewContributions = (def: AllViewDef) => [
  allViews.item(def),
  commands.item({
    id: allViewCommandId(def.id),
    title: afterName(def.label, "を開く"),
    group: "操作",
    icon: def.icon,
    keywords: [`${def.reading[0]}をひらく`, `${def.reading[1]}wohiraku`, ...ALL_WORDS, ...(def.words ?? [])].join(" "),
    fromPopout: "main",
    when: () => canShowAllView(def),
    run: () => navigate({ name: "allView", id: def.id }),
  }),
  ...(def.unsavedSurface ? [routeLeaveGuards.item(leaveAllView(def.id, def.unsavedSurface))] : []),
];
