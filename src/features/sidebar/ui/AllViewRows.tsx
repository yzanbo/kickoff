import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useCommandKeyProps } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { CheckItem } from "@/foundation/ui/kit/menuParts";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { href, useRoute, type AllViewId } from "@/foundation/ui/navigation/router";
import { allViewCommandId, resolveAllView } from "@/features/projects/ui";
import { NAV_ROWS_SHOWN_LABEL, useNavRowsShown } from "./useNavRowsShown";

/**
 * 左のサイドバーの上の段（新しいチャット・「全」の行・検索）の入れ物。どの行の右クリックでも、新しいチャットとどの「全」の行を出すかの
 * チェックを開く（設定の「表示」の NavRowsField と同じ）。検索の行は隠せないので、ほかを全部隠しても右クリックの入口が残る
 */
export function NavRows({ children }: { children: ReactNode }) {
  const { toggles } = useNavRowsShown();
  const menu = useContextMenu();
  return (
    <>
      <div className="nav-rows" onContextMenu={(e) => menu.open(e)}>
        {children}
      </div>
      {/* 入れ物の外に置く（メニューは portal でも React のイベントは親へ伝わるので、メニューの中の右クリックで開き直さないように） */}
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label={NAV_ROWS_SHOWN_LABEL} onClose={menu.close}>
          <div className="menu-label">{NAV_ROWS_SHOWN_LABEL}</div>
          {toggles.map((t) => (
            <CheckItem key={t.key} label={t.label} checked={t.shown} onSelect={() => t.setShown(!t.shown)} />
          ))}
        </PopupMenu>
      )}
    </>
  );
}

/** 左のサイドバーの上の「全」の行（全プロジェクト・全ノートなど。projects の表 allViews のうち、表示にしているものを並びの順に。右クリックは NavRows） */
export function AllViewRows() {
  const route = useRoute();
  const { allViewRows: rows } = useNavRowsShown();
  // 知らない・このウィンドウで使えない画面の URL は全プロジェクトを出すので、出している画面の行を選んでいる地にする
  const current = route.name === "allView" ? resolveAllView(route.id)?.id : undefined;
  return rows.map(({ id, label, icon }) => <AllViewRow key={id} id={id} label={label} icon={icon} active={id === current} />);
}

/** 「全」の行 1 つ（⌘K の「〜を開く」と同じ。その項目にキーを付けていれば、乗せたときの説明と読み上げに添える） */
function AllViewRow({ id, label, icon: Icon, active }: { id: AllViewId; label: string; icon: LucideIcon; active: boolean }) {
  const keyProps = useCommandKeyProps(allViewCommandId(id));
  return (
    <a className={cx("nav-row", active && "active")} href={href({ name: "allView", id })} {...keyProps}>
      <Icon size={15} /> {label}
    </a>
  );
}
