import type { ReactNode } from "react";
import type { Route } from "@/foundation/ui/navigation/router";
import type { RecentRef } from "./recentModel";

/** ⌘K の 1 行（押すと route へ移る。run があれば、移らずにそれを呼ぶ） */
export interface PaletteItem {
  key: string;
  label: ReactNode;
  /** 名前（照合に使う文。ぴったり・頭から合うかもこれで見る。@shared/foundation/search/nameMatch） */
  text: string;
  /** 名前のほかの言い方（読み・英語・番号つきの名前・パスなど。名前と同じ重さで照合する） */
  aliases?: readonly string[];
  /** 右の薄い文（プロジェクトの名前など。照合では名前より低い手がかり） */
  hint: string;
  /** 出さない手がかり（チャットのブランチ名・グループ名など。チップで見えているもの。照合では hint と同じく名前より低い） */
  extras?: readonly string[];
  /** 名前がぴったり合ったとき、ほかのぴったりの行より上に置く（使い方の点数によらない。同じ番号のタスクのうち、ツールバーのプロジェクトのもの） */
  exactFirst?: boolean;
  /** 開いたものを指すもの（選んだら「最近開いたもの」と使い方の点数に覚える。何も打たないときの最近開いたものの行もこれで引く） */
  recent?: RecentRef;
  /** 選んでも ⌘K を閉じない（「もっと見る」） */
  stay?: boolean;
  /** 選んでも後ろの画面が替わらない（設定など、上に重ねて開く行・どこでも効く操作）。⌘K だけを閉じ、下に開いているダイアログ・ポップオーバーは残す */
  overDialog?: boolean;
  /** 見える所の手前まで来たら呼ぶ（長い節の続きを描き足す行。選んでも run で同じことをする） */
  onNear?: () => void;
  /**
   * 持ち主がほかで見つけた行（GitHub の検索）。打った言葉が名前になくても出し、節の中で照合した行の下に届いた順で足す
   * （点数で並べ替えないので、あとから届いても上の行を動かさない）
   */
  foundOutside?: boolean;
  /** 右の薄い文の前に置く印（プロジェクトの印） */
  hintMark?: ReactNode;
  /** 名前のすぐ後ろに並べるチップ（チャットのグループと作業場所） */
  chips?: ReactNode;
  icon: ReactNode;
  route?: Route;
  /** 移らずにする操作（「ポートを使っているプロセス」を開くなど） */
  run?: () => void;
  /** 別ウィンドウで開く（⌘Enter・右クリック。省いた行は別ウィンドウで開けず、⌘Enter は Enter と同じ） */
  openInWindow?: () => void;
  /** 行の右端に出すキー（省けば keyCommand のいまのキー。null ならキーを出さない） */
  keys?: ReactNode;
  /** 「キーを付ける」で開く、キーの登録の一覧の項目の id（画面・操作の行だけ。設定の「ショートカット」のその行を開く） */
  keyCommand?: string;
  /** Enter の動きの名前（一覧の下の案内。省けば「開く」） */
  pickLabel?: string;
}
