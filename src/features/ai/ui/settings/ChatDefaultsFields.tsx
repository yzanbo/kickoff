import { providerCan, PROVIDERS } from "@shared/ai/providers";
import { fastNote, inheritLabels, modelOf, offersProviderDefaultModel, showsFast } from "./chatDefaultsModel";
import type { ModelOption } from "@shared/ai/types";
import { type ChatDefaults, type ChatDefaultsPatch, type EffortLevel, type PermissionMode, type ProviderId } from "@shared/settings/types";
import { useModels } from "@/features/ai/ui/stores/providers";
import { AutoCompactOptions, EFFORT_UNSET_LABEL, EffortOptions, ModelOptions, PermissionOptions, providerDefaultModelLabel } from "@/features/ai/ui/options/AiOptions";
import { CheckField, Field } from "@/foundation/ui/kit/Field";

/** 「アプリの設定に従う」を表す select の値 */
const INHERIT = "__inherit__";
/** 「その AI の既定のモデル」（null）を表す select の値（Claude Code のほかの AI だけ） */
const PROVIDER_DEFAULT = "";
/** 自動圧縮の上限の説明 */
const AUTO_COMPACT_HELP = "この量に近づくと、AI が会話を自動で要約します。チャットごとの上限は、チャット欄の右下の円から変えられます。";

type ChatDefaultsFieldsProps =
  /** アプリの設定の AI の既定（項目をすべて持つ） */
  | { provider: ProviderId; value: ChatDefaults; onChange: (next: ChatDefaults) => void; inherit?: undefined }
  /** プロジェクトの AI の既定（書いた項目だけ。書いていない項目は inherit = アプリの設定のその AI の既定に従う。null は読み込み中） */
  | { provider: ProviderId; value: ChatDefaultsPatch; onChange: (next: ChatDefaultsPatch) => void; inherit: ChatDefaults | null };

/**
 * AI の新しいチャットの既定の欄（モデル・推論の深さ・権限モード・自動圧縮の上限・ファストモード）。アプリの設定の「AI の既定」とプロジェクトの設定の「AI」が使う。
 * モデルの「その AI の既定」（null）は Claude Code のほかの AI だけ。ファストモードは、ファストモードを持つ AI（Claude Code・Codex）と、モデルのどれかが対応している AI だけ、自動圧縮の上限は、上限を渡せる AI だけ出す
 */
export function ChatDefaultsFields(props: ChatDefaultsFieldsProps) {
  const models = useModels(props.provider);
  return props.inherit === undefined ? <AppFields {...props} models={models} /> : <InheritFields {...props} models={models} />;
}

function AppFields({ provider, value, onChange, models }: Extract<ChatDefaultsFieldsProps, { inherit?: undefined }> & { models: ModelOption[] }) {
  const claude = !offersProviderDefaultModel(provider);
  const set = (patch: Partial<ChatDefaults>) => onChange({ ...value, ...patch });
  const currentModel = modelOf(models, value.model);
  return (
    <>
      <div className="ai-defaults-grid">
        <Field label="モデル">
          <select value={value.model ?? PROVIDER_DEFAULT} onChange={(e) => set({ model: claude ? e.target.value : e.target.value || null })}>
            {!claude && <option value={PROVIDER_DEFAULT}>{providerDefaultModelLabel(provider, models)}</option>}
            <ModelOptions models={models} value={value.model} />
          </select>
        </Field>
        <Field label="推論の深さ（effort）">
          <select value={value.effort ?? ""} onChange={(e) => set({ effort: (e.target.value || null) as EffortLevel | null })}>
            <option value="">{EFFORT_UNSET_LABEL}</option>
            <EffortOptions model={currentModel} models={models} />
          </select>
        </Field>
        <Field label="権限モード" help={claude ? "参照資料へのファイル編集ツールによる書き込みは、どのモードでも断ります。" : "参照資料への書き込みは、どのモードでも断ります。"}>
          <select value={value.permission_mode} onChange={(e) => set({ permission_mode: e.target.value as PermissionMode })}>
            <PermissionOptions model={currentModel} />
          </select>
        </Field>
        {providerCan(provider, "auto_compact_window") && (
          <Field label="自動圧縮の上限" help={AUTO_COMPACT_HELP}>
            <select value={value.auto_compact_tokens ?? ""} onChange={(e) => set({ auto_compact_tokens: e.target.value ? Number(e.target.value) : null })}>
              <AutoCompactOptions provider={provider} value={value.auto_compact_tokens} window={null} />
            </select>
          </Field>
        )}
      </div>
      {showsFast(provider, models) && (
        <CheckField
          className="ai-defaults-fast"
          label="ファストモードを使う"
          help={
            PROVIDERS[provider].fastModeNote ? (
              <>
                {PROVIDERS[provider].fastModeNote}
                {fastNote(currentModel)}
              </>
            ) : undefined
          }
          checked={value.fast_mode}
          disabled={currentModel ? !currentModel.supports_fast_mode : false}
          onChange={(on) => set({ fast_mode: on })}
        />
      )}
    </>
  );
}

function InheritFields({ provider, value, onChange, inherit, models }: Extract<ChatDefaultsFieldsProps, { inherit: ChatDefaults | null }> & { models: ModelOption[] }) {
  /** キーを消すと、アプリの設定に従う */
  const set = <K extends keyof ChatDefaultsPatch>(key: K, next: ChatDefaultsPatch[K] | typeof INHERIT) => {
    const patch = { ...value };
    if (next === INHERIT) delete patch[key];
    else patch[key] = next as ChatDefaultsPatch[K];
    onChange(patch);
  };
  const currentModel = modelOf(models, value.model === undefined ? inherit?.model : value.model);
  // アプリの設定の値（「アプリの設定に従う」の横に出す）
  const app = inheritLabels(provider, models, inherit);
  return (
    <>
      <Field label="モデル">
        <select
          value={value.model === undefined ? INHERIT : (value.model ?? PROVIDER_DEFAULT)}
          onChange={(e) => set("model", e.target.value === INHERIT ? INHERIT : e.target.value || null)}
        >
          <option value={INHERIT}>アプリの設定に従う（{app.model}）</option>
          {offersProviderDefaultModel(provider) && <option value={PROVIDER_DEFAULT}>{providerDefaultModelLabel(provider, models)}</option>}
          <ModelOptions models={models} value={value.model} />
        </select>
      </Field>
      <Field label="推論の深さ（effort）">
        <select
          value={value.effort === undefined ? INHERIT : (value.effort ?? "")}
          onChange={(e) => set("effort", e.target.value === INHERIT ? INHERIT : ((e.target.value || null) as EffortLevel | null))}
        >
          <option value={INHERIT}>アプリの設定に従う（{app.effort}）</option>
          <option value="">{EFFORT_UNSET_LABEL}</option>
          <EffortOptions model={currentModel} models={models} />
        </select>
      </Field>
      <Field label="権限モード">
        <select value={value.permission_mode ?? INHERIT} onChange={(e) => set("permission_mode", e.target.value as PermissionMode | typeof INHERIT)}>
          <option value={INHERIT}>アプリの設定に従う（{app.permission}）</option>
          <PermissionOptions model={currentModel} />
        </select>
      </Field>
      {providerCan(provider, "auto_compact_window") && (
        <Field label="自動圧縮の上限" help={AUTO_COMPACT_HELP}>
          <select
            value={value.auto_compact_tokens === undefined ? INHERIT : (value.auto_compact_tokens ?? "")}
            onChange={(e) => set("auto_compact_tokens", e.target.value === INHERIT ? INHERIT : e.target.value ? Number(e.target.value) : null)}
          >
            <option value={INHERIT}>アプリの設定に従う（{app.autoCompact}）</option>
            <AutoCompactOptions provider={provider} value={value.auto_compact_tokens} window={null} />
          </select>
        </Field>
      )}
      {showsFast(provider, models) && (
        <Field label="ファストモード">
          <select
            value={value.fast_mode === undefined ? INHERIT : value.fast_mode ? "on" : "off"}
            onChange={(e) => set("fast_mode", e.target.value === INHERIT ? INHERIT : e.target.value === "on")}
          >
            <option value={INHERIT}>アプリの設定に従う（{app.fast}）</option>
            <option value="on" disabled={currentModel ? !currentModel.supports_fast_mode : false}>
              使う{fastNote(currentModel)}
            </option>
            <option value="off">使わない</option>
          </select>
        </Field>
      )}
    </>
  );
}
