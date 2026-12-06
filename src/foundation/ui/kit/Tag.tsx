import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { cx } from "@/foundation/ui/lib/cx";

/** チップの見た目（意味は Tag の説明） */
type TagLook = "outline" | "ring" | "solid";

/**
 * チップやバッジ（状態・種類・名前の小さな丸い印。styles/types/tag.css の .tag）。look は outline（色の枠）・ring（内側の線）・solid（白い文字の塗り）、
 * 省けば色の文字と薄い地。色は className のクラスか style で --tag-color を入れる
 */
export function Tag({ look, className, ...rest }: { look?: TagLook } & HTMLAttributes<HTMLSpanElement>) {
  return <span className={cx("tag", className)} data-look={look} {...rest} />;
}

/** 押せるチップ（Tag と同じ見た目のボタン。押すと変える・選ぶもの） */
export function TagButton({ look, className, ...rest }: { look?: TagLook } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cx("tag", className)} data-look={look} {...rest} />;
}
