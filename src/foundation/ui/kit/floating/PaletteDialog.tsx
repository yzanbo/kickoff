import "./PaletteDialog.css";
import { useEffect, type KeyboardEvent, type ReactNode } from "react";
import { keyHints, useCommandKeys, withKey } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { revealPage } from "@/foundation/ui/lib/overlays";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { paletteFilterKeys } from "@/foundation/ui/kit/keys";
import { rovingStep } from "@/foundation/ui/kit/list/roving";
import type { ActiveDescendantList } from "@/foundation/ui/kit/list/useRovingList";

/** usePaletteDialog が返すもの（PaletteDialog に渡す）。選んだら、画面を替える前に revealPage、画面の替わらないもの（別ウィンドウで開く・設定など上に重ねて開く）は close を呼ぶ */
export interface PaletteModal extends ReturnType<typeof useModalDialog> {
  /** パレットと、その下に開いているダイアログ・ポップオーバーを閉じる（開いたままだと、替わった画面が見えない。書きかけを持つダイアログは残る） */
  revealPage: () => void;
}

/** パレットのダイアログ（背景を押したら閉じる） */
export function usePaletteDialog(onClose: () => void): PaletteModal {
  const { ref, close, dialogProps } = useModalDialog({ onClose });
  return {
    ref,
    close,
    dialogProps,
    revealPage: () => {
      close();
      revealPage();
    },
  };
}

/** 絞り込みの行（bars）の読み上げの名前: text に、切り替えるキー（paletteFilterKeys。既定は Tab / ⇧Tab）を添える（キーのないものは省く） */
export function usePaletteFilterLabel(text: string): string {
  const next = useCommandKeys(paletteFilterKeys.next);
  const previous = useCommandKeys(paletteFilterKeys.previous);
  return withKey(text, keyHints([[[next, previous].filter(Boolean).join(" / "), "切り替え"]]));
}

/**
 * 入力欄の絞り込みのキー（paletteFilterKeys）なら、次（1）・前（-1）を onStep に渡して true（input.onKeyDown に返す。
 * ほかのキーは false で、候補の一覧のキーに渡す）
 */
export function paletteFilterKey(e: KeyboardEvent, onStep: (step: 1 | -1) => void): boolean {
  const step = rovingStep(e, paletteFilterKeys);
  if (step === null) return false;
  e.preventDefault();
  onStep(step);
  return true;
}

/**
 * パレットの骨組み（⌘K・⌘⇧A・全文検索）: 入力欄の行（icon・入力欄・その後ろの物）・絞り込みの行（bars）・role="listbox" の一覧（children に role="option" の行）。
 * 一覧の下の添え書きは footer。入力欄の ↑↓・Enter は nav（useRovingList の activeDescendant）。onKeyDown が true を返したキーは nav に渡さない（Tab で絞り込みを回すなど）。
 * ↑↓ で選んだ行を見える所へ動かす
 */
export function PaletteDialog({
  modal,
  nav,
  className,
  label,
  icon,
  input,
  inputAfter,
  bars,
  footer,
  children,
}: {
  modal: PaletteModal;
  nav: ActiveDescendantList;
  className?: string;
  label?: string;
  icon: ReactNode;
  input: { value: string; onChange(value: string): void; placeholder: string; label?: string; onKeyDown?(e: KeyboardEvent<HTMLInputElement>): boolean };
  inputAfter?: ReactNode;
  bars?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { ref, dialogProps } = modal;
  const { activeId } = nav;
  useEffect(() => {
    if (activeId) ref.current?.querySelector(`#${CSS.escape(activeId)}`)?.scrollIntoView({ block: "nearest" });
  }, [activeId, ref]);
  return (
    <dialog ref={ref} className={cx("palette floating", className)} aria-label={label} {...dialogProps}>
      <div className="palette-input bar">
        {icon}
        <input
          autoFocus
          value={input.value}
          placeholder={input.placeholder}
          aria-label={input.label}
          onChange={(e) => input.onChange(e.target.value)}
          onKeyDown={(e) => input.onKeyDown?.(e) || nav.onKeyDown(e)}
          aria-activedescendant={activeId}
        />
        {inputAfter}
      </div>
      {bars}
      <ul className="palette-list" role="listbox">
        {children}
      </ul>
      {footer}
    </dialog>
  );
}
