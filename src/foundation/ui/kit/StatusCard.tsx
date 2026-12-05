import "./StatusCard.css";
import type { ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { StatusDot, toneOf } from "./StatusDot";

interface Props {
  title: string;
  /** true = 使える / false = 使えない / null = 対応予定 / undefined = 確認中 */
  ok: boolean | null | undefined;
  detail: ReactNode;
  badge?: string;
  /** 外からそのカードを指すとき（スクロールして見せる）の id と、足すクラス */
  id?: string;
  className?: string;
}

/** 外部 CLI（Claude Code・gh など）の状態表示 */
export function StatusCard({ title, ok, detail, badge, id, className }: Props) {
  return (
    <div id={id} className={cx("card", className)}>
      <div className="status-title">
        <StatusDot tone={toneOf(ok)} />
        {title}
        {badge && <span className="badge">{badge}</span>}
      </div>
      <div className="status-detail">{detail}</div>
    </div>
  );
}

