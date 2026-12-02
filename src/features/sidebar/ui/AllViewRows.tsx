import { cx } from "@/foundation/ui/lib/cx";
import { href, useRoute } from "@/foundation/ui/navigation/router";
import { availableAllViews, resolveAllView } from "@/features/projects/ui";

/** 左のサイドバーの上の「全」の行（全プロジェクト・全ノートなど。projects の表 allViews のうち、このウィンドウで使えるものを並びの順に） */
export function AllViewRows() {
  const route = useRoute();
  // 知らない・このウィンドウで使えない画面の URL は全プロジェクトを出すので、出している画面の行を選んでいる地にする
  const current = route.name === "allView" ? resolveAllView(route.id)?.id : undefined;
  return availableAllViews().map(({ id, label, icon: Icon }) => (
    <a key={id} className={cx("nav-row", id === current && "active")} href={href({ name: "allView", id })}>
      <Icon size={15} /> {label}
    </a>
  ));
}
