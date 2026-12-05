import "./SearchField.css";
import { Search, X } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { matchKeyOf, useCommandKeys } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { IconButton } from "./IconButton";
import { fieldKeys } from "./keys";

/** 一覧を名前で絞り込む検索欄（消すボタン付き）。検索語があるときの検索語を消すキー（fieldKeys.clearSearch。Esc）は、パネルを閉じる Esc より先に検索語を消す */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  className,
  children,
  autoFocus,
  onKeyDown,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  className?: string;
  autoFocus?: boolean;
  /** 候補の ↑↓・Enter（useRovingList の onKeyDown）。検索語を消すキーは欄が先に扱う */
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  /** 欄の右端に置くもの（全文検索を開くボタンなど） */
  children?: ReactNode;
}) {
  const clearKey = useCommandKeys(fieldKeys.clearSearch);
  return (
    <div className={cx("search-field", className)}>
      <Search size={13} className="muted" aria-hidden />
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (value && matchKeyOf(e, fieldKeys.clearSearch)) {
            // 文を消すだけにする（同じ Esc で <dialog> まで閉じないように）
            consumeKey(e, { immediate: true });
            onChange("");
          } else onKeyDown?.(e);
        }}
      />
      {value && (
        <IconButton icon={X} iconSize={12} className="search-field-clear" label="検索を解除" keys={clearKey ?? undefined} onClick={() => onChange("")} />
      )}
      {children}
    </div>
  );
}
