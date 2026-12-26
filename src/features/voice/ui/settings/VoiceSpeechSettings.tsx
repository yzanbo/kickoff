import "./VoiceLocalSetup.css";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Square, Volume2 } from "lucide-react";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { Speaker, systemVoices } from "@/features/voice/ui/mode/speaker";
import { VOICE_TTS_RATES } from "./voiceOptions";
import { VOICE_SPEECH_ITEM_NAME } from "@shared/voice/settingsNames";

/** 試しに読む文（話す言語が英語なら英語） */
const sampleText = (language: string) => (language === "en" ? "Hello. I will read the AI's replies in this voice." : "こんにちは。この声で AI の返答を読み上げます。");

const onVoicesChanged = (listener: () => void) => {
  speechSynthesis.addEventListener("voiceschanged", listener);
  return () => speechSynthesis.removeEventListener("voiceschanged", listener);
};

/**
 * この Mac の声の名前の一覧（Chromium は声の一覧をあとから読み込むので、届いたら読み直す）。
 * getVoices は呼ぶたびに別の配列を返すので、変わったかを比べられるよう、名前をつないだ文字で読む
 */
function useSystemVoiceNames(language: string): string[] {
  const names = useSyncExternalStore(onVoicesChanged, () => systemVoices(language).map((v) => v.name).join("\n"));
  return names === "" ? [] : names.split("\n");
}

/** 設定の「音声入力」の読み上げ（音声モード）: 自動読み上げ・この Mac の声・速さと「試しに聞く」 */
export function VoiceSpeechSettings({ settings, apply }: { settings: AppSettings; apply: (patch: Partial<AppSettings>) => void }) {
  const voices = useSystemVoiceNames(settings.voice_language);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latestRef = useLatest(settings);
  // 読み上げる部品は初めて試すときに作る（描く中で ref に書かない）
  const speaker = useRef<Speaker | null>(null);
  const speakerOf = () => {
    if (!speaker.current) speaker.current = new Speaker(() => latestRef.current, setSpeaking, setError);
    return speaker.current;
  };
  useEffect(() => () => speaker.current?.stop(), []);
  // 設定を閉じた・別の項目へ移ったら読み上げをやめる（ページを離れるときも）
  useWindowEvent("pagehide", () => speaker.current?.stop());

  const preview = () => {
    setError(null);
    if (speaking) return speaker.current?.stop();
    speakerOf().enqueue(sampleText(settings.voice_language));
  };

  return (
    <Field as="div" label={VOICE_SPEECH_ITEM_NAME.label} help="読み上げには、この Mac の声を使います。コードや表は「画面に出しました」と伝えます。">
      <CheckField label="AI の返答を自動で読み上げる" checked={settings.voice_tts_enabled} onChange={(enabled) => apply({ voice_tts_enabled: enabled })} />
      <div className="voice-speech-row">
        <label className="voice-speech-field">
          <span>声</span>
          <select value={settings.voice_tts_voice} onChange={(e) => apply({ voice_tts_voice: e.target.value })}>
            <option value="">話す言語の既定の声</option>
            {voices.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="voice-speech-field">
          <span>速さ</span>
          <select value={settings.voice_tts_rate} onChange={(e) => apply({ voice_tts_rate: Number(e.target.value) })}>
            {VOICE_TTS_RATES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn voice-speech-preview" onClick={preview}>
          {speaking ? <Square size={13} aria-hidden /> : <Volume2 size={14} aria-hidden />}
          {speaking ? "止める" : "試しに聞く"}
        </button>
      </div>
      <ErrorText message={error ?? undefined} />
    </Field>
  );
}
