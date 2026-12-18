import type { KeyboardEvent } from "react";
import { DRAFT_SUMMARY_TEXTS } from "@shared/composer/draftSummaryFlow";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { composerKeys } from "@/features/composer/ui/keys";
import { storage } from "@/features/composer/ui/storage";
import type { SummaryEntry } from "@shared/composer/summaryStore";
import type { DraftSummaryState } from "./useDraftSummary";

/**
 * 入力欄の上の要約の案の欄: 直せる案の文・［置き換える］［作り直す］［やめる］・「次回から確かめずに置き換える」。
 * ⌘Enter で置き換え、Esc でやめる（どちらもここで使い切り、入力欄の枠のキー・パネルを閉じるキーに渡さない）。
 * 文の欄は .composer-field を付けない（⌘L・候補・送るキーの対象にしない）
 */
export function SummaryProposal({ s, entry }: { s: DraftSummaryState; entry: Extract<SummaryEntry, { phase: "ready" }> }) {
  const [autoReplace, setAutoReplace] = useSetting(storage.settings.summaryAutoReplace);
  const value = entry.edited ?? entry.summary;
  const dismiss = () => {
    s.dismiss();
    s.focusField();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (matchKeyOf(e, composerKeys.applySummary)) {
      consumeKey(e);
      s.applyProposal();
    } else if (matchKeyOf(e, composerKeys.dismissSummary)) {
      consumeKey(e);
      dismiss();
    }
  };
  return (
    <div className="draft-summary-proposal" role="group" aria-label="要約の案" onKeyDown={onKeyDown}>
      <div className="draft-summary-proposal-head">
        <span className="field-label">要約の案</span>
        {entry.changed && <span className="draft-summary-changed small">{DRAFT_SUMMARY_TEXTS.changed}</span>}
      </div>
      <textarea className="draft-summary-text" aria-label="要約の案の文" value={value} rows={1} onChange={(e) => s.edit(e.target.value)} />
      <div className="draft-summary-proposal-actions">
        <label className="draft-summary-auto small">
          <input type="checkbox" checked={autoReplace} onChange={(e) => setAutoReplace(e.target.checked)} />
          次回から確かめずに置き換える
        </label>
        <button type="button" className="btn" data-size="sm" onClick={dismiss}>
          やめる
        </button>
        <button type="button" className="btn" data-size="sm" disabled={s.waiting} onClick={s.regenerate}>
          作り直す
        </button>
        <button type="button" className="btn btn-primary" data-size="sm" disabled={value.trim() === ""} onClick={s.applyProposal}>
          置き換える
        </button>
      </div>
    </div>
  );
}
