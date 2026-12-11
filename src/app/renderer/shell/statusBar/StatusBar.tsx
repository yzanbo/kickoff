import "./StatusBar.css";
import { useCommandKeys, withKey } from "@/foundation/ui/commands";
import { ChoiceMenu } from "@/foundation/ui/kit/ChoiceMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { cx } from "@/foundation/ui/lib/cx";
import { STATUS_BAR_MODE_LABELS, STATUS_BAR_MODES, useStatusBarMode } from "@/foundation/ui/shell/statusBarMode";
import { statusBarItems, type StatusBarItem } from "@/foundation/ui/shell/points";

/** その側の項目を order の順に描く */
function Items({ items, projectId }: { items: readonly StatusBarItem[]; projectId: number | undefined }) {
  return items.map(({ id, Item }) => <Item key={id} projectId={projectId} />);
}

/**
 * ステータスバー。項目は持ち主の機能が statusBarItems に登録する（左: 設定・接続が切れたときのチップ・オフライン・CLI が使えないときのチップ・ブランチ・ポート・再開の確かめ /
 * 右: AI ごとの使用状況。ターミナルの開閉は右上）。この部品は項目を side・order の順に並べるだけ。
 * 出し方（表示 / 下端に寄せたときだけ表示 / 非表示。useStatusBarMode）は、ステータスバーの右クリックと設定の「表示」で選ぶ。下端に寄せたときだけ出すときは、
 * 画面の上に重ねて出し（縦の幅を取らない）、乗せている間・中の詳細を開いている間は出したままにする（.status-bar.auto-hide）。
 * 隠しているときは、項目の Fallback だけを描く（ポートのポップオーバーを ⌘K から開けるように）
 */
export function StatusBar({ projectId }: { projectId?: number }) {
  const settingsKeys = useCommandKeys("settings.open");
  const [mode, setMode] = useStatusBarMode();
  const menu = useContextMenu();
  const items = statusBarItems.items().filter((i) => i.when?.() ?? true);
  if (mode === "hide") return items.map(({ id, Fallback }) => Fallback && <Fallback key={id} />);
  return (
    <footer className={cx("status-bar", mode === "hover" && "auto-hide")} onContextMenu={menu.open}>
      <Items items={items.filter((i) => i.side === "start")} projectId={projectId} />
      <span className="spacer" />
      <Items items={items.filter((i) => i.side === "end")} projectId={projectId} />
      {menu.menu && (
        <ChoiceMenu
          at={menu.menu.at}
          title="ステータスバー"
          values={STATUS_BAR_MODES}
          labels={STATUS_BAR_MODE_LABELS}
          value={mode}
          titles={{ hide: `戻すときは、${withKey("設定", settingsKeys)}の「表示」→「ステータスバー」から` }}
          onPick={setMode}
          onClose={menu.close}
        />
      )}
    </footer>
  );
}
