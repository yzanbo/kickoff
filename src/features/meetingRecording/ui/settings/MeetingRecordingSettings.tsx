import type { AppSettings } from "@shared/foundation/contract/settings";
import {
  MEETING_RECORDING_LANGUAGE_LABELS,
  MEETING_RECORDING_LANGUAGES,
  MEETING_RECORDING_METHOD_LABELS,
  MEETING_RECORDING_METHODS,
  type MeetingRecordingLanguage,
  type MeetingRecordingMethod,
} from "@shared/meetingRecording/types";
import {
  MEETING_RECORDING_HOTKEY_ITEM_NAME,
  MEETING_RECORDING_LANGUAGE_ITEM_NAME,
  MEETING_RECORDING_LICENSES_ITEM_NAME,
  MEETING_RECORDING_LOCAL_SETUP_ITEM_NAME,
  MEETING_RECORDING_MACOS_SETUP_ITEM_NAME,
  MEETING_RECORDING_METHOD_ITEM_NAME,
} from "@shared/meetingRecording/settingsNames";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { Field } from "@/foundation/ui/kit/Field";
import { ResultMessage } from "@/foundation/ui/kit/SaveActions";
import { StatusDot } from "@/foundation/ui/kit/StatusDot";
import { saveSettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { SettingsMark } from "@/features/settings/ui";
import { useVoiceStatus, VoiceModelList } from "@/features/voice/ui";
import { MEETING_RECORDING_LICENSES } from "@shared/meetingRecording/licenses";
import { LicenseList } from "../LicenseList";
import { useMeetingRecordingStatus } from "../store";
import { HotkeyField } from "./HotkeyField";

/** 方法ごとのひとこと（どちらもこの Mac の中で起こし、会議の音声を外に出さない） */
const METHOD_HELP: Record<MeetingRecordingMethod, string> = {
  local: "正確です。whisper.cpp と ffmpeg を入れ、モデルをダウンロードしておきます。",
  macos: "速く、入れるものはありません（macOS 26 以上）。聞き取りは Whisper より劣ることがあります。",
};

/**
 * 設定: 会議の録音。文字起こしの方法（チャット欄の音声入力とは別に選ぶ）→ 話す言語 → 選んだ方法の準備と、いま録り始められるか。
 * 変えたらその場で保存する（音声入力の節と同じ）
 */
export function MeetingRecordingSettings() {
  const settings = useAppSettings().data;
  const status = useMeetingRecordingStatus().data;
  const voice = useVoiceStatus();
  const save = useAction<"save">();
  if (!settings) return null;
  const apply = (patch: Partial<AppSettings>) => void save.run("save", () => saveSettings(patch), { done: "保存しました" });
  const method = settings.meeting_recording_method;
  return (
    <section className="section">
      <h2>会議の録音</h2>
      <p className="field-help">
        ノートの欄から会議を録音し、録りながら文字にします。文字起こしはこの Mac の中だけで行い、会議の音声を外に送りません。
        <ResultMessage result={save.result} />
      </p>

      <SettingsMark id={MEETING_RECORDING_METHOD_ITEM_NAME.id}>
        <Field label={MEETING_RECORDING_METHOD_ITEM_NAME.label} help={METHOD_HELP[method]}>
          <select value={method} onChange={(e) => apply({ meeting_recording_method: e.target.value as MeetingRecordingMethod })}>
            {MEETING_RECORDING_METHODS.map((m) => (
              <option key={m} value={m}>
                {MEETING_RECORDING_METHOD_LABELS[m]}
              </option>
            ))}
          </select>
        </Field>
      </SettingsMark>

      <SettingsMark id={MEETING_RECORDING_LANGUAGE_ITEM_NAME.id}>
        <Field label={MEETING_RECORDING_LANGUAGE_ITEM_NAME.label} help="区切りごとに起こすので、言語の自動の判別はしません。">
          <select value={settings.meeting_recording_language} onChange={(e) => apply({ meeting_recording_language: e.target.value as MeetingRecordingLanguage })}>
            {MEETING_RECORDING_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {MEETING_RECORDING_LANGUAGE_LABELS[l]}
              </option>
            ))}
          </select>
        </Field>
      </SettingsMark>

      {/* 準備は選んでいる方法の分だけ出す（ほかの方法の準備を ⌘K から指して開いたときは、節を開くだけで光らない） */}
      {method === "local" && (
        <SettingsMark id={MEETING_RECORDING_LOCAL_SETUP_ITEM_NAME.id}>
          <Field as="div" label={MEETING_RECORDING_LOCAL_SETUP_ITEM_NAME.label} help="モデルは音声入力と同じものを使います（どちらかで落とせば両方で使えます）。">
            <VoiceModelList models={voice.data?.local.models} selected={settings.meeting_recording_model} onSelect={(id) => apply({ meeting_recording_model: id })} />
          </Field>
        </SettingsMark>
      )}
      {method === "macos" && (
        <SettingsMark id={MEETING_RECORDING_MACOS_SETUP_ITEM_NAME.id}>
          <Field as="div" label={MEETING_RECORDING_MACOS_SETUP_ITEM_NAME.label}>
            <p className="field-help">入れるものはありません。話す言語のモデルがまだなければ、はじめて使うときに macOS がダウンロードします。</p>
          </Field>
        </SettingsMark>
      )}

      <p className="field-help">
        <StatusDot tone={status === undefined ? "pending" : status.ready ? "ok" : "ng"} />{" "}
        {status === undefined ? "確認中…" : status.ready ? "会議の録音を始められます。" : status.reason}
      </p>

      <SettingsMark id={MEETING_RECORDING_HOTKEY_ITEM_NAME.id}>
        <HotkeyField value={settings.meeting_recording_hotkey} onChange={(next) => apply({ meeting_recording_hotkey: next })} />
      </SettingsMark>

      <SettingsMark id={MEETING_RECORDING_LICENSES_ITEM_NAME.id}>
        <Field as="div" label={MEETING_RECORDING_LICENSES_ITEM_NAME.label} help="話者分離のコマンドに入れている部品と、初めて使うときにこの Mac にダウンロードするモデルです。">
          <LicenseList licenses={MEETING_RECORDING_LICENSES} />
        </Field>
      </SettingsMark>
    </section>
  );
}
