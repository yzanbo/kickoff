import "./WindowHeaderContent.css";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNarrowLayout } from "@/foundation/ui/kit/layout/useMediaQuery";
import { cx } from "@/foundation/ui/lib/cx";

const HeaderHost = createContext<{
  host: HTMLElement | null;
  setHost: (host: HTMLElement | null) => void;
  shown: boolean;
} | null>(null);

/** 最大表示した欄の上の操作行を、プロジェクト情報の共通ヘッダーとして使う */
export function MaximizedHeader({ active, children }: { active: boolean; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  // ツールパネルを出さない縦 1 列では、見出しも元の画面の中に置く
  const narrow = useNarrowLayout();
  const shown = active && !narrow;
  return (
    <HeaderHost.Provider value={{ host, setHost, shown }}>
      {children}
    </HeaderHost.Provider>
  );
}

/** 欄のドラッグ領域より後、左上・右上の固定ボタンより前に置く */
export function MaximizedHeaderBar() {
  const target = useContext(HeaderHost);
  return target?.shown ? <header ref={(element) => target.setHost(element)} className="maximized-header page-header" aria-label="プロジェクト情報" /> : null;
}

/** 見出しをいま移す先（共通ヘッダーを出していて、描き終えているときだけ。移さないときは null） */
function useHoistHost(): HTMLElement | null {
  const target = useContext(HeaderHost);
  return (target?.shown && target.host) || null;
}

/** 同じ見出しと操作を移す。通常表示では元の位置に戻し、データや設定の状態は二重に持たない */
export function WindowHeaderContent({ children }: { children: ReactNode }) {
  const host = useHoistHost();
  return host ? createPortal(children, host) : children;
}

/**
 * 共通ヘッダーへ移せる画面の見出し: 中身（children）を WindowHeaderContent で移し、移している間は空になった入れ物に hoisted を付ける
 * （隠して見出しの分を空けないため。隠すのは持ち主の CSS）。after は移さずに入れ物に残すもの
 */
export function HoistableHeader({ className, after, children }: { className: string; after?: ReactNode; children: ReactNode }) {
  const hoisted = useHoistHost() !== null;
  return (
    <header className={cx(className, hoisted && "hoisted")}>
      <WindowHeaderContent>{children}</WindowHeaderContent>
      {after}
    </header>
  );
}
