// 「話者の名前」の欄（録音のノートの上の行から開くダイアログ）: 話者ごとに名前を入れ、声の見本を鳴らして確かめ、一度に付ける。
// 取り違えに気づいたら「人数を入れて分け直す」で側ごとの人数を入れて分け直す（macOS 15 以上だけ。付けた名前の対応はコアが残す）
import "./SpeakerNamesDialog.css";
import { Play } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "@shared/foundation/errors";
import { PYANNOTE_LICENSE } from "@shared/meetingRecording/licenses";
import type { MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { openDialog } from "@/foundation/ui/kit/openDialog";
import { meetingRecordingApi } from "../api";
import { openLicenses } from "../LicensesDialog";
import { initialNames, namesToSave, readCount, sampleOf } from "./speakersModel";

interface Options {
  /** 声の見本を鳴らす（ノートの再生のバーで） */
  play: (audio: string, ms: number) => void;
  /** 人数を入れて分け直せるか（macOS 15 以上） */
  canRecount: boolean;
}

export function openSpeakerNames(recording: MeetingRecordingSummary, options: Options): void {
  openDialog((close) => <SpeakerNamesDialog recording={recording} {...options} onClose={close} />);
}

function SpeakerNamesDialog({ recording, play, canRecount, onClose }: { recording: MeetingRecordingSummary; onClose: () => void } & Options) {
  const labels = recording.speakers?.labels ?? [];
  const [names, setNames] = useState(() => initialNames(recording));
  const [counts, setCounts] = useState({ mic: "", app: "" });
  const [error, setError] = useState<string | null>(null);
  const action = useAction<"names" | "recount">();
  const params = { recordingId: recording.id };
  const save = () =>
    void action
      .run("names", () => meetingRecordingApi("PUT /api/meeting-recordings/:recordingId/speakers", { params, body: { names: namesToSave(labels, names) } }))
      .then(onClose, (e: unknown) => setError(errorMessage(e)));
  const hasApp = recording.source.kind !== "none";
  const recount = () => {
    const mic = readCount(counts.mic);
    const app = hasApp ? readCount(counts.app) : null;
    if (mic === "invalid" || app === "invalid") return setError("人数は 1〜20 で入れてください（空なら任せます）");
    void action
      .run("recount", () => meetingRecordingApi("POST /api/meeting-recordings/:recordingId/diarize", { params, body: { counts: { mic, app } } }))
      .then(onClose, (e: unknown) => setError(errorMessage(e)));
  };
  return (
    <Dialog
      title="話者の名前"
      size={460}
      onClose={onClose}
      onSubmit={save}
      actions={<DialogActions onCancel={onClose} submit={{ label: "名前を付ける", busyLabel: "付けています…", busy: action.busy === "names", disabled: action.busy !== null }} />}
    >
      <p className="field-help">名前はノートの「話者 1: 」などと置き換わります。空の欄は番号のままにします。</p>
      <div className="meeting-recording-speakers">
        {labels.map((label) => {
          const sample = sampleOf(recording, label);
          return (
            <label key={label} className="meeting-recording-speaker">
              <span>{label}</span>
              <input type="text" value={names[label] ?? ""} placeholder="名前" onChange={(e) => setNames({ ...names, [label]: e.target.value })} />
              {sample && <IconButton icon={Play} iconSize={14} label={`${label}の声の見本を鳴らす`} onClick={() => play(sample.audio, sample.ms)} />}
            </label>
          );
        })}
      </div>
      {canRecount && (
        <fieldset className="meeting-recording-recount">
          <legend>人数を入れて分け直す</legend>
          <p className="field-help">1 つの側で 5 人以上話したときなど、取り違えがあれば側ごとの人数を入れて分け直します（空の側は任せます）。</p>
          <label className="meeting-recording-speaker">
            <span>マイクの側</span>
            <input type="text" inputMode="numeric" value={counts.mic} placeholder="任せる" onChange={(e) => setCounts({ ...counts, mic: e.target.value })} />
          </label>
          {hasApp && (
            <label className="meeting-recording-speaker">
              <span>アプリの側</span>
              <input type="text" inputMode="numeric" value={counts.app} placeholder="任せる" onChange={(e) => setCounts({ ...counts, app: e.target.value })} />
            </label>
          )}
          <p className="field-help">
            初めて使うときに {PYANNOTE_LICENSE.name}（{PYANNOTE_LICENSE.license}・約 21MB）をダウンロードします。{" "}
            <button type="button" className="link-button accent" onClick={openLicenses}>
              ライセンスの一覧
            </button>
          </p>
          <button type="button" className="btn" data-size="sm" disabled={action.busy !== null} onClick={recount}>
            {action.busy === "recount" ? "頼んでいます…" : "分け直す"}
          </button>
        </fieldset>
      )}
      <ErrorText message={error ?? undefined} />
    </Dialog>
  );
}
