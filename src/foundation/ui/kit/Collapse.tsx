import "./Collapse.css";
import { useEffect, useState, type ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";

/** 閉じる動き（--panel-motion-duration）が終わったはずの時間。動きの終わりの知らせが来なくても、これで中身を外す */
const CLOSE_FALLBACK_MS = 400;

/**
 * 開閉で高さがなめらかに変わる入れ物（サイドバーのプロジェクト・グループ・まとまりの開閉）。
 * 閉じる動きのあいだは中身を残し、閉じきったら外す。indent: 中身を字下げして縦の線でつなぐ（どこに入っているかが分かるように）
 */
export function Collapse({ open, indent = false, children }: { open: boolean; indent?: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);
  // 開くときは中身を先に出し（高さは下の effect が、閉じた高さで一度描いてから開く）、閉じるときはすぐ閉じる動きを始める
  if (open && !mounted) setMounted(true);
  if (!open && expanded) setExpanded(false);
  useEffect(() => {
    if (!open) {
      // 動きを減らす設定のときは、動きの終わりの知らせが来ないので、すぐ外す
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setMounted(false);
        return;
      }
      // ウィンドウが裏にあるときなど、動きの終わりの知らせが来ないこともあるので、時間がたったら外す
      const timer = setTimeout(() => setMounted(false), CLOSE_FALLBACK_MS);
      return () => clearTimeout(timer);
    }
    // 閉じた高さで一度描いてから開く（そうしないと動かない）
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setExpanded(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [open]);
  if (!mounted) return null;
  return (
    <div
      className={cx("collapse", expanded && "open", indent && "indent")}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && !open) setMounted(false);
      }}
    >
      <div className="collapse-inner">{children}</div>
    </div>
  );
}
