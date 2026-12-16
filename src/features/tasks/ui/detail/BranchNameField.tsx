import { ChevronDown, Sparkles } from "lucide-react";
import { TASK_BRANCH_PREFIXES } from "@shared/tasks/branches";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import {
  BRANCH_PREFIX_NONE_LABEL,
  BRANCH_PREFIX_NONE_VALUE,
  parseBranchPrefixValue,
} from "@/features/tasks/ui/settings/TaskBranchSettingsFields";
import { BranchSuggestPanel } from "./BranchSuggestPanel";
import type { BranchSuggestState } from "./useBranchSuggest";

/**
 * 「新しいワークツリー」下のブランチ名入力と提案操作欄。
 * 左端に接頭辞（8 候補＋「なし」・状態表示）の 1 枠選択、右に後ろの名前、下の操作行に左側 1 プッシュ実効設定・右寄せで［AI に考えてもらう］［∨］を置く
 */
export function BranchNameField({
  b,
  projectId,
  common,
}: {
  b: BranchSuggestState;
  projectId: number;
  common: boolean;
}) {
  return (
    <div className="task-branch-block">
      <div className="task-start-branch">
        <div className={cx("task-branch-prefix", !b.aiCanEdit && "locked")}>
          <span className="task-branch-prefix-face" aria-hidden="true">
            <span className="task-branch-prefix-value">{b.prefix ?? BRANCH_PREFIX_NONE_LABEL}</span>
            <ChevronDown size={12} className="task-branch-prefix-chevron" />
            <span className="task-branch-prefix-state">{b.aiCanEdit ? "AI編集可" : "AI編集不可"}</span>
          </span>
          <select
            className="task-branch-prefix-select"
            aria-label="ブランチ名の接頭辞"
            value={b.prefix ?? BRANCH_PREFIX_NONE_VALUE}
            onChange={(e) => b.setPrefix(parseBranchPrefixValue(e.target.value))}
          >
            {TASK_BRANCH_PREFIXES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            <option value={BRANCH_PREFIX_NONE_VALUE}>{BRANCH_PREFIX_NONE_LABEL}</option>
          </select>
        </div>
        <input
          type="text"
          className="task-branch-suffix"
          aria-label="ブランチの名前"
          value={b.suffix}
          spellCheck={false}
          onChange={(e) => b.setSuffix(e.target.value)}
        />
      </div>

      {b.canSuggest && (
        <div className="task-branch-suggest-bar">
          <span className="task-branch-one-push-meta muted small">
            {b.canOnePush ? b.onePushLabel : "この AI は 1 プッシュ提案に未対応です"}
          </span>
          <div className="task-branch-suggest-actions">
            {b.canOnePush && (
              <button
                type="button"
                className="btn"
                data-size="sm"
                disabled={b.suggesting}
                aria-busy={b.suggesting || undefined}
                onClick={b.suggestOnePush}
              >
                <Sparkles size={13} /> {b.suggesting ? "考えています…" : "AI に考えてもらう"}
              </button>
            )}
            <button
              type="button"
              className="btn task-branch-panel-toggle"
              data-size="sm"
              aria-label="ブランチ名の提案設定"
              aria-expanded={b.panelOpen}
              onClick={b.togglePanel}
            >
              <ChevronDown size={13} className={cx(b.panelOpen && "open")} aria-hidden />
            </button>
          </div>
        </div>
      )}

      <ErrorText message={b.suggestError ?? undefined} />
      {b.panelOpen && <BranchSuggestPanel b={b} projectId={projectId} common={common} />}
    </div>
  );
}
