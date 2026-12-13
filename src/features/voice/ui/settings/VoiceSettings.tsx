import "./VoiceSettings.css";
import { Mic } from "lucide-react";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { VOICE_LANGUAGES, VOICE_PROVIDERS, type VoiceStatus } from "@shared/voice/types";
import { useCommandKeys } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { voiceKeys } from "@/features/voice/ui/keys";
import { useVoiceStatus } from "@/features/voice/ui/store";
import { Field } from "@/foundation/ui/kit/Field";
import { ResultMessage } from "@/foundation/ui/kit/SaveActions";
import { StatusDot } from "@/foundation/ui/kit/StatusDot";
import { saveSettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { SettingsMark } from "@/features/settings/ui";
import { VOICE_PROVIDER_INFO } from "./voiceOptions";
import { VoiceLocalSetup } from "./VoiceLocalSetup";
import { VoiceMacosSetup } from "./VoiceMacosSetup";
import { VoiceOpenAiSetup } from "./VoiceOpenAiSetup";
import { VoiceProviderCard } from "./VoiceProviderCard";
import { VoiceSpeechSettings } from "./VoiceSpeechSettings";
import {
  VOICE_ENABLED_ITEM_NAME,
  VOICE_LANGUAGE_ITEM_NAME,
  VOICE_LOCAL_SETUP_ITEM_NAME,
  VOICE_MACOS_SETUP_ITEM_NAME,
  VOICE_OPENAI_SETUP_ITEM_NAME,
  VOICE_PROVIDER_ITEM_NAME,
  VOICE_SPEECH_ITEM_NAME,
} from "@shared/voice/settingsNames";

/**
 * 設定: 音声入力。上から、使うかのスイッチといま使えるか（1 枚のカード）→ 文字起こしの方法（無料 / 有料のバッジ付きのカード 3 枚）→
 * 話す言語 → 選んだ方法の準備（手順ごとに済んだら ✓）→ 音声モードの読み上げ（声の方法・声・速さ）。変えたらその場で保存する（保存のボタンを押し忘れて効かない、をなくす）
 */
export function VoiceSettings() {
  const settings = useAppSettings().data;
  const voice = useVoiceStatus();
  const save = useAction<"save">();
  if (!settings) return null;
  /** 変えた項目をすぐ保存する（店が応答を待たずに画面をそろえる） */
  const apply = (patch: Partial<AppSettings>) => void save.run("save", () => saveSettings(patch), { done: "保存しました" });
  return (
    <section className="section voice-settings">
      <div className="voice-settings-head">
        <h2>音声入力</h2>
        <span className="voice-settings-saved small">
          <ResultMessage result={save.result} />
          {!save.result && <span className="muted">変えるとすぐ保存されます</span>}
        </span>
      </div>
      <SettingsMark id={VOICE_ENABLED_ITEM_NAME.id}>
        <VoiceHero status={voice.data} enabled={settings.voice_enabled} onToggle={(on) => apply({ voice_enabled: on })} />
      </SettingsMark>

      <SettingsMark id={VOICE_PROVIDER_ITEM_NAME.id}>
        <Field as="div" label={VOICE_PROVIDER_ITEM_NAME.label}>
          <div className="voice-providers" role="radiogroup" aria-label={VOICE_PROVIDER_ITEM_NAME.label}>
            {VOICE_PROVIDERS.map((p) => (
              <VoiceProviderCard key={p} name="voice-provider" info={VOICE_PROVIDER_INFO[p]} selected={settings.voice_provider === p} onSelect={() => apply({ voice_provider: p })} />
            ))}
          </div>
        </Field>
      </SettingsMark>

      <SettingsMark id={VOICE_LANGUAGE_ITEM_NAME.id}>
        <Field label={VOICE_LANGUAGE_ITEM_NAME.label} help="決まった言語で話すなら、選んでおくと正確になります。">
          <select className="voice-language" value={settings.voice_language} onChange={(e) => apply({ voice_language: e.target.value })}>
            {VOICE_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
      </SettingsMark>

      {/* 準備は選んでいる方法の分だけ出す（⌘K からほかの方法の準備を指して開いたときは、節を開くだけで光らない） */}
      {settings.voice_provider === "local" && (
        <SettingsMark id={VOICE_LOCAL_SETUP_ITEM_NAME.id}>
          <VoiceLocalSetup voice={voice} model={settings.voice_model} onModel={(voiceModel) => apply({ voice_model: voiceModel })} />
        </SettingsMark>
      )}
      {settings.voice_provider === "macos" && (
        <SettingsMark id={VOICE_MACOS_SETUP_ITEM_NAME.id}>
          <VoiceMacosSetup voice={voice} language={settings.voice_language} />
        </SettingsMark>
      )}
      {settings.voice_provider === "openai" && (
        <SettingsMark id={VOICE_OPENAI_SETUP_ITEM_NAME.id}>
          <VoiceOpenAiSetup status={voice.data} settings={settings} apply={apply} />
        </SettingsMark>
      )}

      <SettingsMark id={VOICE_SPEECH_ITEM_NAME.id}>
        <VoiceSpeechSettings status={voice.data} settings={settings} apply={apply} />
      </SettingsMark>
    </section>
  );
}

/** いちばん上のカード: 使うかのスイッチと、いま使えるか（使えなければ理由）・使い方 */
function VoiceHero({ status, enabled, onToggle }: { status: VoiceStatus | undefined; enabled: boolean; onToggle: (on: boolean) => void }) {
  const tone = status === undefined ? "pending" : status.ready ? "ok" : enabled ? "ng" : "na";
  const state = status === undefined ? "確認中…" : status.ready ? "使えます" : enabled ? "準備が必要です" : "オフ";
  const toggleKey = useCommandKeys(voiceKeys.toggleDictation);
  return (
    <div className={cx("voice-hero card", status?.ready && "ready")}>
      <span className="voice-hero-icon" aria-hidden>
        <Mic size={18} />
      </span>
      <div className="voice-hero-body">
        <label className="voice-hero-title">
          <span>{VOICE_ENABLED_ITEM_NAME.label}</span>
          <input type="checkbox" role="switch" className="switch" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
        </label>
        <p className="voice-hero-state">
          <StatusDot tone={tone} />
          <b>{state}</b>
          {status && !status.ready && <span className="muted">— {enabled ? status.reason : "スイッチを入れると、マイクのボタンで話せるようになります。"}</span>}
        </p>
        <p className="field-help">
          チャット欄・AI からの質問の「その他」の欄のマイク{toggleKey && `（${toggleKey}）`}を 1 回押して話し始め、話し終わったらもう一度押すと、文字になって入ります（押したまま話して離しても入ります）。
          チャット欄の波形のボタンは音声モードで、話し終わったら送るか入力欄に入れ、AI の返答を読み上げます。
        </p>
      </div>
    </div>
  );
}
