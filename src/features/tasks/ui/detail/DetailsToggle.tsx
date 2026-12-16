import "./DetailsToggle.css";
import { ChevronDown } from "lucide-react";
import { cx } from "@/foundation/ui/lib/cx";

/**
 * タスクを始めるポップオーバーの［∨］（押すと詳しい欄を開き、開いている間は矢印を上に向ける）。
 * ブランチ名の提案と AI の欄で、同じ見た目・動きにする
 */
export function DetailsToggle({ open, label, onToggle }: { open: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" className="btn task-details-toggle" data-size="sm" aria-label={label} aria-expanded={open} onClick={onToggle}>
      <ChevronDown size={13} className={cx(open && "open")} aria-hidden />
    </button>
  );
}
