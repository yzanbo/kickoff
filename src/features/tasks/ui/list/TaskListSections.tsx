import { BellDot } from "lucide-react";
import type { FoldLook } from "@/foundation/ui/kit/FoldHead";

/** 大グループ・フォルダ・取り込み待ちの見出し（薄い背景と太字。状態の小見出し FOLD_ROW より強い） */
export const FOLD_GROUP: FoldLook = { wrap: "row-section", head: "custom-group-head tasks-group-head", name: "custom-group-name", count: "custom-group-count", iconSize: 13 };

/** 押されていない確かめの印（AI が出した確かめがまだ押されていない。右に置き、左端のチャットの「回答待ち」の点と同じ色でも形を分けるため点付きのベル） */
export function PendingMark({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="task-row-mark task-row-pending" data-state="needs-input" data-tip={`AI の確かめが ${count} 件あります（押すまで待っています）`}>
      <BellDot size={13} aria-label={`AI の確かめが ${count} 件あります`} />
    </span>
  );
}
