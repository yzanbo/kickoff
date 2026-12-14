// 「会議の録音を始める・止めるキー」: いまのキーを出し、「キーを変える」で次に押したキーを覚える（メインが登録し直す）。既定は開発版と製品版で別。
// 設定の会議の録音の欄（HotkeyField）とショートカットの一覧の行（HotkeyShortcutKeys）が、同じアプリの設定 meeting_recording_hotkey を読み書きする
import "./HotkeyField.css";
import { useState, type KeyboardEvent } from "react";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { hotkeyLabel, meetingRecordingHotkeyOf } from "@shared/meetingRecording/hotkey";
import { MEETING_RECORDING_HOTKEY_ITEM_NAME } from "@shared/meetingRecording/settingsNames";
import { keyCaptureProps } from "@/foundation/ui/commands";
import { Field } from "@/foundation/ui/kit/Field";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { saveSettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { hotkeyOfPress } from "./hotkeyModel";

/** いまのキーの表示（null = 既定のキー。開発版と製品版で既定が違う） */
export const hotkeyText = (value: string | null): string => hotkeyLabel(meetingRecordingHotkeyOf(value, import.meta.env.DEV));

/** いまのキーと「キーを変える」「既定に戻す」（value が null なら既定のキー） */
function HotkeyKeys({ value, onChange }: { value: string | null; onChange: (next: string | null) => void }) {
  const [capturing, setCapturing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const stop = () => {
    setCapturing(false);
    setNote(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!capturing) return;
    consumeKey(e);
    if (e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey) return stop();
    const got = hotkeyOfPress(e);
    if (got === null) return;
    if (!got.ok) return setNote(got.reason);
    stop();
    onChange(got.accelerator);
  };
  return (
    <>
      <span className="meeting-recording-hotkey">
        <kbd>{hotkeyText(value)}</kbd>
        <button type="button" className="btn" data-size="sm" {...keyCaptureProps} onKeyDown={onKeyDown} onBlur={stop} onClick={() => (capturing ? stop() : setCapturing(true))}>
          {capturing ? "キーを押してください（Esc でやめる）" : "キーを変える"}
        </button>
        {value !== null && !capturing && (
          <button type="button" className="btn" data-size="sm" onClick={() => onChange(null)}>
            既定に戻す
          </button>
        )}
      </span>
      {note && <span className="field-help">{note}</span>}
    </>
  );
}

export function HotkeyField({ value, onChange }: { value: string | null; onChange: (next: string | null) => void }) {
  return (
    <Field as="div" label={MEETING_RECORDING_HOTKEY_ITEM_NAME.label} help="ほかのアプリを前に出していても効きます。録っていなければ前回の置き場所に、前回の音で録り始めます。">
      <HotkeyKeys value={value} onChange={onChange} />
    </Field>
  );
}

/** ショートカットの一覧の行の右（設定が届く前は何も出さない。保存に失敗したら行の中に出す） */
export function HotkeyShortcutKeys() {
  const settings = useAppSettings().data;
  const save = useAction<"save">();
  if (!settings) return null;
  const apply = (patch: Partial<AppSettings>) => void save.run("save", () => saveSettings(patch));
  return (
    <span className="meeting-recording-hotkey-row">
      <HotkeyKeys value={settings.meeting_recording_hotkey} onChange={(next) => apply({ meeting_recording_hotkey: next })} />
      <ErrorText message={save.error} />
    </span>
  );
}
