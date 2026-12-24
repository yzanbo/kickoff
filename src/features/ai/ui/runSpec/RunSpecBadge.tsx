import "./RunSpecBadge.css";
import { runSpecItems, runSpecTip, runSpecTipLine, type RunSpec } from "@shared/ai/runSpec";
import { cx } from "@/foundation/ui/lib/cx";
import { ProviderIcon } from "@/features/ai/ui/provider/ProviderIcon";

/**
 * 動かし方のバッジ（AI の印・モデル・推論の深さ・権限モード・ファスト・ultracode）。子チャットのカード・孫の行・サブエージェントのカードで同じもの。
 * 分かる項目だけを並べ、親（parent）と違う項目は太字にする。推論の深さは、実際の値を知らせる AI なら届くまで出さず、予定と違えば太字にする。
 * 乗せると全部を文字で出す（既定・親の値・分からない項目も）。tipHead はその文の先頭に足す行（サブエージェントの種類など、バッジに並べない値）
 */
export function RunSpecBadge({ spec, parent, className, tipHead }: { spec: RunSpec; parent: RunSpec | null; className?: string; tipHead?: string }) {
  const items = runSpecItems(spec, parent);
  const tip = runSpecTip(spec, parent);
  return (
    <span className={cx("run-spec tag", className)} data-look="outline" title={tipHead ? `${tipHead}\n${tip}` : tip}>
      {items.map((item) =>
        item.key === "provider" ? (
          <span key={item.key} className={cx("run-spec-provider", item.differs && "differs")} aria-label={item.text}>
            <ProviderIcon provider={spec.provider} size={12} />
          </span>
        ) : (
          <span key={item.key} className={cx("run-spec-item", item.differs && "differs", item.changed && "changed")}>
            {item.text}
          </span>
        ),
      )}
    </span>
  );
}

/**
 * 推論の深さだけ（バッジと同じ決め方と見た目: 実際の値が届くまでは出さず、予定と違う実際の値は太字）。
 * 「サブエージェント N 件」の一覧の行など、バッジ全体は出さない所で使う。出す深さがなければ何も出さない
 */
export function RunSpecEffort({ spec }: { spec: RunSpec }) {
  const item = runSpecItems(spec, null).find((i) => i.key === "effort");
  if (!item) return null;
  return (
    <span className={cx("run-spec-effort", item.changed && "changed")} title={runSpecTipLine(spec, null, "effort")}>
      {item.text}
    </span>
  );
}
