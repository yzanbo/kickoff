// 設定の「会議の録音を始める・止めるキー」: いまのキーを出し、「キーを変える」で次に押したキーを覚える（メインが登録し直す）。既定は開発版と製品版で別
import "./HotkeyField.css";
import { useState, type KeyboardEvent } from "react";
import { hotkeyLabel, meetingRecordingHotkeyOf } from "@shared/meetingRecording/hotkey";
import { MEETING_RECORDING_HOTKEY_ITEM_NAME } from "@shared/meetingRecording/settingsNames";
import { keyCaptureProps } from "@/foundation/ui/commands";
import { Field } from "@/foundation/ui/kit/Field";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { hotkeyOfPress } from "./hotkeyModel";

export function HotkeyField({ value, onChange }: { value: string | null; onChange: (next: string | null) => void }) {
  const [capturing, setCapturing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const current = hotkeyLabel(meetingRecordingHotkeyOf(value, import.meta.env.DEV));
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
    <Field as="div" label={MEETING_RECORDING_HOTKEY_ITEM_NAME.label} help="ほかのアプリを前に出していても効きます。録っていなければ前回の置き場所に、前回の音で録り始めます。">
      <div className="meeting-recording-hotkey">
        <kbd>{current}</kbd>
        <button type="button" className="btn" data-size="sm" {...keyCaptureProps} onKeyDown={onKeyDown} onBlur={stop} onClick={() => (capturing ? stop() : setCapturing(true))}>
          {capturing ? "キーを押してください（Esc でやめる）" : "キーを変える"}
        </button>
        {value !== null && !capturing && (
          <button type="button" className="btn" data-size="sm" onClick={() => onChange(null)}>
            既定に戻す
          </button>
        )}
      </div>
      {note && <span className="field-help">{note}</span>}
    </Field>
  );
}
