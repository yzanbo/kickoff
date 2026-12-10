import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { matchKeyOf, type KeyEntry } from "@/foundation/ui/commands";
import { useFloating } from "@/foundation/ui/hooks/useFloating";
import { cx } from "@/foundation/ui/lib/cx";
import { menuKeys } from "./keys";

/**
 * メニューの項目の横に開く子のメニューの開閉。
 * trigger は開く項目に渡す（乗せる・押す・子のメニューを開くキー（→）で開く。メニューは閉じない）。同じメニューのほかの項目に乗せたら閉じる
 * （子のメニューの中にさらに子のメニューを開くときは、開いた項目のある子のメニューのほかの項目に乗せたら閉じる）。
 * back は子のメニューを閉じるキー（←）で子のメニューを閉じて、開いた項目にピントを戻す
 */
export function useSubmenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = (e: { currentTarget: HTMLElement }) => setAnchor(e.currentTarget);
  // ほかの項目に乗せたら閉じる（子のメニューと開く項目の上では閉じない）
  useEffect(() => {
    const menu = anchor?.closest<HTMLElement>(".menu");
    if (!menu) return;
    const onOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // 開いた項目のあるメニュー（それ自身が子のメニューのこともある）の外の、子のメニューの上では閉じない
      const flyout = target.closest(".menu-flyout");
      if ((flyout && flyout !== menu) || target.closest(".menu-submenu") === anchor) return;
      if (target.closest("button")) setAnchor(null);
    };
    menu.addEventListener("mouseover", onOver);
    return () => menu.removeEventListener("mouseover", onOver);
  }, [anchor]);
  return {
    /** 開いている項目（閉じていれば null） */
    anchor,
    close: () => setAnchor(null),
    back: () => {
      anchor?.focus();
      setAnchor(null);
    },
    trigger: {
      role: "menuitem" as const,
      className: cx("menu-submenu", anchor && "open"),
      "aria-haspopup": "menu" as const,
      "aria-expanded": anchor !== null,
      onMouseEnter: open,
      onClick: open,
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (!matchKeyOf(e, menuKeys.openSubmenu)) return;
        e.preventDefault();
        open(e);
      },
    },
  };
}

/**
 * 項目の横に開く子のメニュー（useSubmenu の anchor の横）。メニューの右に、入らなければ左に出し、下にはみ出すなら上へ寄せる
 * （useFloating。自分の大きさが変わったら置き直す）。top layer に出すが、要素はメニューの中に置くので、外側のクリックでメニューごと閉じる。
 * 次・前のキー（↑↓）はこの中だけで動き（data-menu-scope）、項目の上の子のメニューを閉じるキー（←）で閉じて開いた項目に戻る（onBack）
 */
export function MenuFlyout({
  anchor,
  label,
  className,
  onBack,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  className?: string;
  onBack: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFloating(ref, () => {
    const item = anchor.getBoundingClientRect();
    const menu = anchor.closest(".menu")?.getBoundingClientRect() ?? item;
    // 横はメニューの外側、縦は項目の 6px 上（子のメニューの最初の項目が、開いた項目と同じ高さに並ぶ）にそろえる
    return { anchor: { left: menu.left, right: menu.right, top: item.top - 6, bottom: item.bottom }, side: "right", gap: 4 };
  });
  return (
    <div
      ref={ref}
      popover="manual"
      className={cx("menu floating menu-flyout", className)}
      role="menu"
      aria-label={label}
      data-menu-scope
      onKeyDown={(e) => {
        // 閉じるキーは項目の上でだけ（入力欄では文字の間を動く）
        if (matchKeyOf(e, menuKeys.closeSubmenu) && (e.target as HTMLElement).tagName === "BUTTON") {
          e.preventDefault();
          // 子のメニューの中の子のメニューで押したとき、外側の子のメニューまで閉じない
          e.stopPropagation();
          onBack();
        }
      }}
    >
      {children}
    </div>
  );
}

/** 横に子のメニューを開く項目（useSubmenu ＋ MenuFlyout。乗せる・押す・→ で開き、← で戻る。キーは menuKeys） */
export function MenuSub({ label, icon, menuLabel, className, children }: { label: ReactNode; icon?: ReactNode; menuLabel: string; className?: string; children: ReactNode }) {
  const sub = useSubmenu();
  return (
    <>
      <button {...sub.trigger}>
        {icon} {label}
        <ChevronRight size={14} className="menu-submenu-chevron" aria-hidden />
      </button>
      {sub.anchor && (
        <MenuFlyout anchor={sub.anchor} label={menuLabel} className={className} onBack={sub.back}>
          {children}
        </MenuFlyout>
      )}
    </>
  );
}

/**
 * 項目の横に開く、上に探す欄の付いた選ぶ一覧（MenuFlyout の中）。探す欄の文は呼ぶ側が持ち（query・onQuery。絞り込みも呼ぶ側）、
 * 探す欄で決めるキー（pickKey。宣言は呼ぶ側の keys.ts）を押すと onPickKey を呼ぶ（扱ったら true を返し、キーの既定の動きを止める）。
 * children は一覧の項目、before は探す欄と一覧の間（新しく作る項目など）、after は一覧の下（添え書き）
 */
export function SearchPickFlyout({
  anchor,
  label,
  onBack,
  query,
  onQuery,
  placeholder,
  searchLabel,
  pickKey,
  onPickKey,
  before,
  after,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  onBack: () => void;
  query: string;
  onQuery: (query: string) => void;
  placeholder: string;
  searchLabel: string;
  pickKey: KeyEntry;
  onPickKey: () => boolean;
  before?: ReactNode;
  after?: ReactNode;
  children: ReactNode;
}) {
  return (
    <MenuFlyout anchor={anchor} label={label} className="project-pick" onBack={onBack}>
      <input
        className="project-pick-search"
        type="text"
        value={query}
        autoFocus
        placeholder={placeholder}
        aria-label={searchLabel}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (matchKeyOf(e, pickKey) && onPickKey()) e.preventDefault();
        }}
      />
      {before}
      <div className="project-pick-list">{children}</div>
      {after}
    </MenuFlyout>
  );
}
