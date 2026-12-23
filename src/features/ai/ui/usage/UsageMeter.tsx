import "./UsageMeter.css";
import type { UsageWindow } from "@shared/ai/types";
import { cx } from "@/foundation/ui/lib/cx";
import { formatReset, resetInShort } from "@/foundation/ui/lib/time";
import { useNow } from "@/foundation/ui/hooks/useNow";
import { usageLevel, usageWindowLabel } from "./usage";

/** 使用率の段階（色。idle = 枠が始まっていない・数値がない） */
type Severity = "idle" | "normal" | "warning" | "critical";

function severityOf(utilization: number | null): Severity {
  return utilization === null ? "idle" : usageLevel(utilization);
}

// 色だけで状態を伝えないよう、注意以上はアイコンとラベルを必ず添える
const SEVERITY_LABELS: Record<Severity, string | null> = {
  idle: null,
  normal: null,
  warning: "⚠ 残りわずか",
  critical: "⛔ 上限間近",
};

/**
 * 使用率のバー（使用枠のメーター・チャット欄のコンテキストウィンドウで共通）。使用率に応じて 通常 → 注意 → 上限間近 と色が変わる。
 * percent が null なら、まだ始まっていない枠（灰色）。label は読み上げの名前、valueText は読み上げる値
 */
export function UsageBar({
  percent,
  label,
  valueText,
  className,
  mark = null,
}: {
  percent: number | null;
  label: string;
  valueText: string;
  className?: string;
  /** 目印の縦線を引く位置（%。コンテキストの自動圧縮が始まるところなど。null なら引かない） */
  mark?: number | null;
}) {
  const width = Math.min(100, Math.max(0, percent ?? 0));
  return (
    <span
      className={cx("meter-track", `meter-${severityOf(percent)}`, className)}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? 0}
      aria-valuetext={valueText}
    >
      <span className="meter-fill" style={{ width: `${width}%` }} />
      {mark !== null && <span className="meter-mark" style={{ left: `${Math.min(100, Math.max(0, mark))}%` }} aria-hidden />}
    </span>
  );
}

interface Props {
  window: UsageWindow;
  compact?: boolean;
  /**
   * ステータスバー用の 1 行表示（短い名前・バー・値を横に並べる）。「残りわずか」「上限間近」の文とリセットまでの残り時間は並べない
   * （バーの色や注意・上限間近の値色と % で分かり、ステータスバーの幅を取るため）。マウスを乗せたときの説明と読み上げには完全な名前を残す
   */
  inline?: boolean;
  /** 枠が始まっていないときの説明 */
  idleText?: string;
  /** 1 行表示で前後の枠と合わせて省略した短い名前（省略時は usageWindowLabel(w, true)） */
  shortLabel?: string;
}

/** 使用枠のメーター（使用率に応じて 通常 → 注意 → 上限間近 と色とラベルが変わる。名前の付け方は usageWindowLabel） */
export function UsageMeter({ window: w, compact, inline, idleText, shortLabel }: Props) {
  // リセットまでの残り時間の表示を進める（時計で描き直すのは、この値を出すメーターだけ）
  const now = useNow(60_000);
  const severity = severityOf(w.utilization);
  const fullLabel = usageWindowLabel(w, false);
  const displayLabel = inline ? (shortLabel ?? usageWindowLabel(w, true)) : fullLabel;
  const reset = formatReset(w.resets_at, now);
  const status = w.utilization !== null && w.utilization >= 100 ? "⛔ 上限に到達" : SEVERITY_LABELS[severity];
  const valueText = w.utilization === null ? "情報なし" : `${Math.round(w.utilization)}%`;
  // 使った量（"120 / 300 回" など）とリセットの時刻
  const detail = w.utilization === null ? idleText : [w.detail, reset].filter(Boolean).join(" ・ ") || undefined;
  const resetShort = resetInShort(w.resets_at, now);
  const bar = <UsageBar percent={w.utilization} label={`${fullLabel}の使用率`} valueText={`${valueText}${status ? `、${status}` : ""}`} />;

  if (inline) {
    return (
      <span
        className={`meter meter-inline meter-${severity}`}
        // 枠の完全な名前も先頭に入れる（狭いウィンドウではステータスバーで名前を隠し、1 行表示では短い名前にするため。StatusBarUsage.css）
        title={[fullLabel, status, detail, w.utilization !== null && resetShort && `${resetShort}にリセット`].filter(Boolean).join("\n")}
      >
        <span className="meter-label">{displayLabel}</span>
        {bar}
        <span className="meter-value">{valueText}</span>
      </span>
    );
  }

  return (
    <div className={`meter meter-${severity} ${compact ? "meter-compact" : ""}`} title={detail ?? undefined}>
      <div className="meter-head">
        <span className="meter-label">{fullLabel}</span>
        <span className="meter-value">{valueText}</span>
      </div>
      {bar}
      {(status || (!compact && detail)) && (
        <div className="meter-foot">
          {status && <span className="meter-status">{status}</span>}
          {!compact && detail && <span className="meter-detail">{detail}</span>}
        </div>
      )}
    </div>
  );
}
