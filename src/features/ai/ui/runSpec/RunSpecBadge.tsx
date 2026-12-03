import "./RunSpecBadge.css";
import { runSpecItems, runSpecTip, type RunSpec } from "@shared/ai/runSpec";
import { cx } from "@/foundation/ui/lib/cx";
import { ProviderIcon } from "@/features/ai/ui/provider/ProviderIcon";

/**
 * 動かし方の札（AI の印・モデル・推論の深さ・権限モード・ファスト）。子チャットのカード・孫の行・サブエージェントのカードで同じもの。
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
