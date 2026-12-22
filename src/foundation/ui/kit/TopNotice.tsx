import "./TopNotice.css";
import type { ReactNode } from "react";

interface TopNoticeProps {
  /** ng なら枠を赤くする */
  tone?: "ng";
  /** 回る印を付ける */
  busy?: boolean;
  title: string;
  /** 見出しの下の説明 */
  detail?: ReactNode;
  /** 中のボタンを押して失敗したときの文 */
  error?: string | null;
  children?: ReactNode;
}

/** アプリ全体に関わる知らせ（コアが止まった・DB が壊れているなど）。画面の上の真ん中に浮かせ、直るか閉じるまで残す */
export function TopNotice({ tone, busy = false, title, detail, error, children }: TopNoticeProps) {
  return (
    <div className="top-notice floating" data-tone={tone} role="alert">
      {busy && <span className="spinner" aria-hidden />}
      <div>
        <strong>{title}</strong>
        {detail && <div className="top-notice-detail">{detail}</div>}
      </div>
      {error && <span className="top-notice-error">{error}</span>}
      {children}
    </div>
  );
}
