import "./OptionChoice.css";
import { ChevronDown } from "lucide-react";
import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { anchorPlacement } from "@/foundation/ui/lib/floating";
import { ChoiceMenu, type ChoiceGroup } from "@/foundation/ui/kit/ChoiceMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { aiKeys } from "@/features/ai/ui/keys";

/**
 * チャット欄の選択（アイコン・名前・▾ のボタン）。押す・開くキー（aiKeys.openOptionMenu。既定 ↑↓）で上に選ぶメニュー（ChoiceMenu）を開き、
 * 選ぶ・メニューを閉じるキー・外側のクリックで閉じてボタンにピントを戻す
 */
export function OptionChoice<T extends string>({
  value,
  display,
  icon,
  groups,
  label,
  title,
  disabled,
  className,
  menuClassName,
  onChange,
  children,
}: {
  value: T;
  /** ボタンに出す名前（選んだ項目の名前と違う表記にしたいとき） */
  display?: string;
  icon: ReactNode;
  groups: readonly ChoiceGroup<T>[];
  label: string;
  title?: string;
  disabled?: boolean;
  className?: string;
  /** 開くメニューに足すクラス（幅など） */
  menuClassName?: string;
  onChange: (value: T) => void;
  /** 開いたメニューの選択肢の下に、区切り線を挟んで並べるもの */
  children?: ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useContextMenu();
  const selected = groups.flatMap((g) => g.choices).find((c) => c.value === value);
  const open = () => button.current && menu.openAt(anchorPlacement(button.current, { side: "above", gap: 6 }), undefined);
  const close = () => {
    menu.close();
    button.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (menu.isOpen || !matchKeyOf(e, aiKeys.openOptionMenu)) return;
    e.preventDefault();
    open();
  };
  return (
    <div className={`option-menu ${className ?? ""}`} data-option-choice={id} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className={`option-button ${menu.isOpen ? "open" : ""}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        title={title}
        disabled={disabled}
        onClick={() => (menu.isOpen ? close() : open())}
      >
        <span className="option-icon">{icon}</span>
        <span className="option-label">{display ?? selected?.label ?? value}</span>
        <ChevronDown size={14} className="option-chevron" aria-hidden />
      </button>
      {menu.menu && (
        <ChoiceMenu
          at={menu.menu.at}
          title={label}
          groups={groups}
          value={value}
          ignore={`[data-option-choice="${id}"]`}
          className={`option-choice-menu ${menuClassName ?? ""}`}
          onPick={onChange}
          onClose={close}
        >
          {children}
        </ChoiceMenu>
      )}
    </div>
  );
}
