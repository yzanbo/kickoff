import { ASK_INSTRUCTION_MAX_CHARS } from "@shared/ai/contract";
import type { SummaryTarget } from "@shared/composer/draftSummaryFlow";
import { AskPickFields, useAskPick, useProviders } from "@/features/ai/ui";
import type { DraftSummaryState } from "./useDraftSummary";

/**
 * ▾・右クリックの「AI を選んで要約…」から開くパネル: 要約に使う AI・モデル・推論の深さ・要約の指示と［この設定で要約］。
 * 開いている間だけ描くので、モデルの一覧は開いた時だけ読む。選んだものは保存しない（閉じたら欄の AI の軽いモデルに戻る）
 */
export function SummaryPickPanel({ s, target, onDone }: { s: DraftSummaryState; target: SummaryTarget | null; onDone: () => void }) {
  const providers = useProviders({ active: true });
  const ask = useAskPick({ defaultProvider: s.askable ? s.provider : null, statuses: providers.data });
  const submit = () => {
    const pick = ask.pick();
    if (!pick) return;
    onDone();
    s.run({ pick, instruction: ask.instruction.trim() || null }, target ?? s.targetNow());
  };
  return (
    <div className="draft-summary-panel">
      <AskPickFields
        s={ask}
        purpose="要約"
        aiLabel="要約に使う AI"
        instructionLabel="要約の指示"
        instructionPlaceholder="例: もっと短く・英語で"
        instructionMaxLength={ASK_INSTRUCTION_MAX_CHARS}
        disabled={s.waiting}
        onSubmit={submit}
      />
      <div className="draft-summary-panel-actions">
        <button type="button" className="btn" data-size="sm" disabled={s.waiting || ask.provider === null} onClick={submit}>
          この設定で要約
        </button>
      </div>
    </div>
  );
}
