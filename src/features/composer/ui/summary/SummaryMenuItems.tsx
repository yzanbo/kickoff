import { DRAFT_SUMMARY_TEXTS, summaryTarget } from "@shared/composer/draftSummaryFlow";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { composerKeys } from "@/features/composer/ui/keys";
import type { Picked } from "@/features/composer/ui/useComposerTextMenu";
import type { SummaryPanel } from "./useSummaryPanel";
import type { DraftSummaryState } from "./useDraftSummary";

/** 右クリックの「要約する」「AI を選んで要約…」（右クリックした時の範囲。選んでいなければ全体） */
export function SummaryMenuItems({ s, panel, picked, text }: { s: DraftSummaryState; panel: SummaryPanel; picked: Picked; text: string }) {
  const target = summaryTarget(text, picked);
  const disabled = s.waiting || target === null;
  return (
    <>
      <MenuItem command={composerKeys.summarize} disabled={disabled || !s.askable} title={s.askable ? undefined : (s.blockReason ?? undefined)} onSelect={() => s.run({ pick: null, instruction: null }, target)}>
        {picked.text.trim() ? "選んだ所を要約する" : "要約する"}
      </MenuItem>
      <MenuItem disabled={disabled} onSelect={() => panel.show(target)}>
        {`${DRAFT_SUMMARY_TEXTS.pick}…`}
      </MenuItem>
      <div className="menu-separator" role="separator" />
    </>
  );
}
