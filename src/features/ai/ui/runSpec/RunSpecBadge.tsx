import "./RunSpecBadge.css";
import { runSpecItems, runSpecTip, runSpecTipLine, type RunSpec } from "@shared/ai/runSpec";
import { cx } from "@/foundation/ui/lib/cx";
import { ProviderIcon } from "@/features/ai/ui/provider/ProviderIcon";

/**
 * 動かし方のバッジ（AI の印・モデル・推論の深さ・権限モード・ファスト）。子チャットのカード・孫の行・サブエージェントのカードで同じもの。
 * 分かる項目だけを並べ、親（parent）と違う項目は太字にする。推論の深さは、実際の値が届くまでの予定を薄く、実際の値が予定と違えば太字にする。
 * 乗せると全部を文字で出す（既定・親の値・予定・分からない項目も）
 */
export function RunSpecBadge({ spec, parent, className }: { spec: RunSpec; parent: RunSpec | null; className?: string }) {
  const items = runSpecItems(spec, parent);
  return (
    <span className={cx("run-spec tag", className)} data-look="outline" title={runSpecTip(spec, parent)}>
      {items.map((item) =>
        item.key === "provider" ? (
          <span key={item.key} className={cx("run-spec-provider", item.differs && "differs")} aria-label={item.text}>
            <ProviderIcon provider={spec.provider} size={12} />
          </span>
        ) : (
          <span key={item.key} className={cx("run-spec-item", item.differs && "differs", item.planned && "planned", item.changed && "changed")}>
            {item.text}
          </span>
        ),
      )}
    </span>
  );
}

/**
 * 推論の深さだけ（バッジと同じ決め方と見た目: 実際の値が届くまでの予定は薄く、予定と違う実際の値は太字。乗せると予定かどうかを文字で出す）。
 * 「サブエージェント N 件」の一覧の行など、バッジ全体は出さない所で使う。出す深さがなければ何も出さない
 */
export function RunSpecEffort({ spec }: { spec: RunSpec }) {
  const item = runSpecItems(spec, null).find((i) => i.key === "effort");
  if (!item) return null;
  return (
    <span className={cx("run-spec-effort", item.planned && "planned", item.changed && "changed")} title={runSpecTipLine(spec, null, "effort")}>
      {item.text}
    </span>
  );
}
