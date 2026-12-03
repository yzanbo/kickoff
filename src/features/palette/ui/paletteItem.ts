import type { ReactNode } from "react";
import type { Route } from "@/foundation/ui/navigation/router";

/** ⌘K の 1 行（押すと route へ移る。run があれば、移らずにそれを呼ぶ） */
export interface PaletteItem {
  key: string;
  label: ReactNode;
  /** 絞り込みに使う文 */
  text: string;
  hint: string;
  /** 右の薄い文の前に置く印（プロジェクトの印） */
  hintMark?: ReactNode;
  /** 名前のすぐ後ろに並べるチップ（チャットのグループと作業場所） */
  chips?: ReactNode;
  icon: ReactNode;
  route?: Route;
  /** 移らずにする操作（「ポートを使っているプロセス」を開くなど） */
  run?: () => void;
}
