import "./VoiceLocalSetup.css";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { OPENAI_TRANSCRIBE_MODELS } from "@shared/voice/openaiModels";
import type { VoiceStatus } from "@shared/voice/types";
import { useCommandKeys } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { CommitInput } from "@/foundation/ui/kit/CommitInput";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { Field } from "@/foundation/ui/kit/Field";
import { OpenAiKeyField } from "./OpenAiKeyField";
import { OPENAI_MODEL_INFO, OPENAI_PRICE_NOTE, perMinuteText } from "./voiceOptions";
import { VoiceStep } from "@/foundation/ui/kit/Steps";
import { VOICE_OPENAI_SETUP_ITEM_NAME } from "@shared/voice/settingsNames";

const isListed = (model: string): model is (typeof OPENAI_TRANSCRIBE_MODELS)[number] => (OPENAI_TRANSCRIBE_MODELS as readonly string[]).includes(model);

/**
 * 「OpenAI」で文字起こしするときの準備: ① API キー（保存したら ✓）② モデル（料金の目安付きのカード）。
 * OpenAI 互換のサーバーを使うときの Base URL とほかのモデル名は「詳しい設定」に畳む（使っていればはじめから開く）
 */
export function VoiceOpenAiSetup({ status, settings, apply }: { status: VoiceStatus | undefined; settings: AppSettings; apply: (patch: Partial<AppSettings>) => void }) {
  const model = settings.voice_openai_model;
  const custom = !isListed(model);
  // Base URL の欄（CommitInput）が保存する決めるキー
  const commitKey = useCommandKeys(fieldKeys.commit);
  return (
    <Field as="div" label={VOICE_OPENAI_SETUP_ITEM_NAME.label}>
      <ol className="voice-steps">
        <VoiceStep n={1} done={status?.openai.key_saved} title="API キーを保存する" badge={status?.openai.key_saved && <span className="badge">保存済み</span>}>
          <p className="field-help">
            OpenAI の API キーを入れます（ChatGPT の契約とは別の、API の利用料の支払いの設定が要ります）。
          </p>
          <OpenAiKeyField saved={status?.openai.key_saved} />
        </VoiceStep>
        <VoiceStep n={2} done={Boolean(model.trim())} title="使うモデル" badge={<span className="voice-price tag paid">有料（使った分だけ）</span>}>
          <div className="voice-models">
            {OPENAI_TRANSCRIBE_MODELS.map((m) => {
              const info = OPENAI_MODEL_INFO[m];
              const selected = m === model;
              return (
                <button
                  key={m}
                  type="button"
                  className={cx("voice-model voice-model-button card", selected && "selected")}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => !selected && apply({ voice_openai_model: m })}
                >
                  <span className="voice-model-head">
                    <span className="voice-model-name">{m}</span>
                    <span className="voice-model-price">{perMinuteText(info.perMinute)}</span>
                  </span>
                  <span className="field-help voice-model-note">{info.note}</span>
                </button>
              );
            })}
          </div>
          <p className="field-help">{OPENAI_PRICE_NOTE}</p>
        </VoiceStep>
      </ol>
      <details className="voice-advanced" open={custom || Boolean(settings.voice_openai_base_url) || undefined}>
        <summary>詳しい設定（OpenAI 互換のサーバーを使うとき）</summary>
        <Field label="Base URL" help={`空なら https://api.openai.com/v1 です。入れたら欄の外を押す${commitKey ? `・${commitKey} で保存します` : "と保存します"}。`}>
          <CommitInput type="url" value={settings.voice_openai_base_url} placeholder="https://api.openai.com/v1" onCommit={(v) => apply({ voice_openai_base_url: v })} />
        </Field>
        <Field label="モデル名" help="上のモデル以外の名前（互換のサーバーのモデルなど）を使うときに入れます。">
          <CommitInput value={custom ? model : ""} placeholder="例: whisper-large-v3" onCommit={(v) => v && apply({ voice_openai_model: v })} />
        </Field>
      </details>
    </Field>
  );
}
