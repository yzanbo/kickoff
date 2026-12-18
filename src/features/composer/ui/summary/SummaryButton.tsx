import { ChevronDown, ListCollapse } from "lucide-react";
import { useState } from "react";
import { DRAFT_SUMMARY_TEXTS } from "@shared/composer/draftSummaryFlow";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Popover } from "@/foundation/ui/kit/Popover";
import { useAskDefault } from "@/features/ai/ui";
import { composerKeys } from "@/features/composer/ui/keys";
import { SummaryPickPanel } from "./SummaryPickPanel";
import type { SummaryPanel } from "./useSummaryPanel";
import type { DraftSummaryState } from "./useDraftSummary";

/**
 * 下の行の要約のボタン（本体と ▾ の組）。本体は欄の AI の軽いモデルで要約し、▾ は AI・モデル・深さ・指示を選ぶパネルを開く。
 * 待つ間は回る印にして押せない。押せない理由は説明に出す。説明のモデル名は、乗せた時だけ読む（7 か所の欄が描くたびに読まない）
 */
export function SummaryButton({ s, panel }: { s: DraftSummaryState; panel: SummaryPanel }) {
  // ref は分けて持つ（ref を含む物のほかの値を描く中で読むと、React Compiler が ref を読んだとみなして最適化をやめる）
  const { anchor, ...pop } = panel;
  const [hovered, setHovered] = useState(false);
  const askDefault = useAskDefault(hovered && s.askable ? s.provider : null);
  const modelLabel = askDefault.data?.model_label;
  const title = s.waiting
    ? DRAFT_SUMMARY_TEXTS.waiting
    : (s.blockReason ?? `${DRAFT_SUMMARY_TEXTS.button}（選んでいればそこだけ、なければ全体を、${s.providerLabel} の${modelLabel ? ` ${modelLabel}` : "軽いモデル"}で短くします）`);
  return (
    <span ref={anchor} className="draft-summary-buttons">
      <IconButton
        icon={ListCollapse}
        label={DRAFT_SUMMARY_TEXTS.button}
        title={title}
        command={composerKeys.summarize}
        size="lg"
        iconSize={16}
        className="draft-summary-main"
        iconClassName={s.waiting ? "draft-summary-waiting" : undefined}
        disabled={s.waiting || s.blockReason !== null}
        aria-busy={s.waiting || undefined}
        onMouseEnter={() => setHovered(true)}
        onClick={() => s.run({ pick: null, instruction: null })}
      />
      <IconButton
        icon={ChevronDown}
        label={DRAFT_SUMMARY_TEXTS.pick}
        title={`${DRAFT_SUMMARY_TEXTS.pick}（AI・モデル・推論の深さ・指示を選んで要約します）`}
        size="sm"
        iconSize={12}
        className="draft-summary-chevron"
        aria-expanded={pop.open}
        disabled={s.waiting}
        onClick={() => pop.toggle(null)}
      />
      {pop.open && (
        <Popover anchor={anchor} at={pop.at} side="above" gap={8} title={DRAFT_SUMMARY_TEXTS.pick} label={DRAFT_SUMMARY_TEXTS.pick} className="chip-popover draft-summary-popover" onClose={pop.close}>
          <SummaryPickPanel s={s} target={pop.target} onDone={pop.close} />
        </Popover>
      )}
    </span>
  );
}
