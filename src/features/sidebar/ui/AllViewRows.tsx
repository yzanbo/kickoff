import { cx } from "@/foundation/ui/lib/cx";
import { CheckItem } from "@/foundation/ui/kit/menuParts";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { href, useRoute } from "@/foundation/ui/navigation/router";
import { resolveAllView } from "@/features/projects/ui";
import { useAllViewsShown } from "./useAllViewsShown";

/** 行の右クリックのメニューと設定の「表示」の欄の名前（同じチェックを置く） */
export const ALL_VIEWS_SHOWN_LABEL = "サイドバーに表示する画面";

/**
 * 左のサイドバーの上の「全」の行（全プロジェクト・全ノートなど。projects の表 allViews のうち、表示にしているものを並びの順に）。
 * どの行の右クリックでも、どの行を出すかのチェックを開く（設定の「表示」の AllViewsField と同じ。全部隠したら設定から戻す）
 */
export function AllViewRows() {
  const route = useRoute();
  const { views, rows, isShown, setShown } = useAllViewsShown();
  const menu = useContextMenu();
  // 知らない・このウィンドウで使えない画面の URL は全プロジェクトを出すので、出している画面の行を選んでいる地にする
  const current = route.name === "allView" ? resolveAllView(route.id)?.id : undefined;
  return (
    <>
      {rows.map(({ id, label, icon: Icon }) => (
        <a key={id} className={cx("nav-row", id === current && "active")} href={href({ name: "allView", id })} onContextMenu={(e) => menu.open(e)}>
          <Icon size={15} /> {label}
        </a>
      ))}
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label={ALL_VIEWS_SHOWN_LABEL} onClose={menu.close}>
          <div className="menu-label">{ALL_VIEWS_SHOWN_LABEL}</div>
          {views.map((v) => (
            <CheckItem key={v.id} label={v.label} checked={isShown(v)} onSelect={() => setShown(v, !isShown(v))} />
          ))}
        </PopupMenu>
      )}
    </>
  );
}
