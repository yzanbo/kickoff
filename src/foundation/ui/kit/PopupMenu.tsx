import { Check } from "lucide-react";
import { createContext, useContext, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { matchKeyOf, useCommandShortcut, type CommandTarget } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import type { Placement } from "@/foundation/ui/lib/floating";
import { useDismiss } from "@/foundation/ui/hooks/useDismiss";
import { useFloating } from "@/foundation/ui/hooks/useFloating";
import { menuKeys } from "./keys";
import { useRovingList } from "./list/useRovingList";
import { useOverlayOpen } from "./overlayCount";

interface Props {
  /** 置く場所（右クリックの位置、または開いたボタンの下。useContextMenu が決める）。描いてから大きさを測って画面の中に収める */
  at: Placement;
  /** "menu" に加えるクラス */
  className?: string;
  label?: string;
  /** 閉じるキー（menuKeys.close。Esc）の扱い（useDismiss と同じ。既定は、重なったいちばん上のメニューだけ閉じる） */
  escape?: "stop" | "pass";
  /** 開くボタンのセレクタ。押しても外側として閉じず、ボタンの側で開閉する（開いているときに押したら閉じる） */
  ignore?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * 右クリック・「…」で開くメニュー。外側のクリック・閉じるキー（Esc）で閉じる。開いたらメニューそのものにピントを置き、menuKeys の次・前（↑↓）で項目を移る
 * （useRovingList の focus。次で先頭・前で最後から）。
 * 開いたあとに自分の大きさを測って画面の中に収め、中身の大きさが変わったら置き直す（呼ぶ側で大きさを見積もらない）。
 * top layer に出すので、ポップオーバー・ダイアログの中から開いても上に出る。サイドバーの横スライド（transform）の中から開いても
 * 位置がずれず、文字の大きさなども開いた場所に影響されないよう、body の直下に出す（モーダルのダイアログの中から開いたときは、そのダイアログの直下。menuHost）
 */
export function PopupMenu({ at, className, label, escape = "stop", ignore, onClose, children }: Props) {
  useOverlayOpen(true);
  // 置く親は開いたときに 1 回だけ決める（開いている間にピントが動いても、置き場所を変えない）
  const [host] = useState(menuHost);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose, { escape, ignore, isCloseKey: (e) => matchKeyOf(e, menuKeys.close) });
  useRovingList({ mode: "focus", ref, global: true, focusSelf: true, items: menuItems, moveKeys: menuKeys });
  useFloating(ref, () => at);
  return createPortal(
    <MenuCloseContext.Provider value={onClose}>
      <div ref={ref} popover="manual" className={cx("menu floating", className)} role="menu" aria-label={label}>
        {children}
      </div>
    </MenuCloseContext.Provider>,
    host,
  );
}

/**
 * メニューを置く親: モーダルのダイアログが開いていれば、そのダイアログ（ピントのあるもの。なければ文書の中でいちばん後ろのもの）、ほかは body。
 * モーダルのダイアログが開いている間は、その外（body の直下）に置いた物は top layer で上に見えても押せず、ピントも入らないため
 */
function menuHost(): HTMLElement {
  const modal = document.activeElement?.closest("dialog:modal") ?? [...document.querySelectorAll("dialog:modal")].at(-1);
  return modal instanceof HTMLElement ? modal : document.body;
}

/**
 * 次・前のキー（↑↓）で移る項目（メニューのボタン）。メニューの中に横に開く一覧（data-menu-scope の付いた要素）があれば、
 * ピントのある側の項目の中だけで動く
 */
function menuItems(root: HTMLElement, active: Element | null): HTMLElement[] {
  const scopeOf = (el: Element) => {
    const inner = el.closest<HTMLElement>("[data-menu-scope]");
    return inner && root.contains(inner) ? inner : root;
  };
  const scope = active && root.contains(active) ? scopeOf(active) : root;
  return [...scope.querySelectorAll<HTMLElement>("button")].filter((b) => scopeOf(b) === scope);
}

/** いちばん近い PopupMenu を閉じる（MenuItem が押されたときに使う） */
const MenuCloseContext = createContext<() => void>(() => {});

/**
 * メニューの 1 項目。押すと、メニューを閉じてから onSelect を行う（閉じるのは PopupMenu から受け取る）。
 * 選択肢は checked（1 つ選ぶ組なら radio も）を付けると、役割（menuitemcheckbox / menuitemradio）と選んでいる印（右端の ✓）を付ける。
 * role を書いた項目は印を描かない（印を自分で描く項目。持ち主の側で checked だけに移す）。danger は削除などの赤い項目。
 * keepOpen はメニューを閉じない（子のメニューのチェックを続けて切り替えるとき）。disabled は押せない項目（理由は title に）。
 * command はキーのある操作（キーの登録の一覧の id か宣言。いくつか渡せば、いまキーのある初めのもの）で、右端にいまのキーを薄く出し（Mac のメニューと同じ。押せない項目も）、読み上げの
 * aria-keyshortcuts にも入れる（押せない項目には入れない）。キーがなければ何も出さず、利用者がキーを付けたら、そのときから出る
 */
export function MenuItem({
  role,
  checked,
  radio,
  danger,
  className,
  title,
  keepOpen,
  disabled,
  command,
  onSelect,
  buttonProps,
  children,
}: {
  role?: "menuitem" | "menuitemradio" | "menuitemcheckbox";
  checked?: boolean;
  radio?: boolean;
  danger?: boolean;
  className?: string;
  title?: string;
  keepOpen?: boolean;
  disabled?: boolean;
  command?: CommandTarget;
  onSelect: () => void;
  /** ボタンに足す属性（ドラッグで並べ替える項目の draggable・ドラッグの知らせ・data- など） */
  buttonProps?: ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, string | undefined>;
  children: ReactNode;
}) {
  const close = useContext(MenuCloseContext);
  const shortcut = useCommandShortcut(command ?? []);
  const mark = role === undefined && checked !== undefined;
  return (
    <button
      {...buttonProps}
      role={role ?? (mark ? (radio ? "menuitemradio" : "menuitemcheckbox") : "menuitem")}
      aria-checked={checked}
      aria-keyshortcuts={(!disabled && shortcut?.aria) || undefined}
      className={cx(className, danger && "danger") || undefined}
      title={title}
      disabled={disabled}
      onClick={() => {
        if (!keepOpen) close();
        onSelect();
      }}
    >
      {children}
      {shortcut && (
        <kbd className="menu-key" aria-hidden>
          {shortcut.label}
        </kbd>
      )}
      {mark && checked && <Check size={14} aria-hidden />}
    </button>
  );
}
