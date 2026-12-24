// 「話者の名前」の欄（録音のノートの上の行から開くダイアログ）: 話者ごとに名前を入れ、声の見本を鳴らして確かめ、一度に付ける。
// 「続きを録る」で録音が分かれたノートは、録音ごとに分けて並べる（話者の番号は録音ごとに振り直しているため）。取り違えに気づいたら「人数を入れて分け直す」で側ごとの人数を入れて分け直す（macOS 15 以上だけ。付けた名前の対応はコアが残す）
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
import { rediarize } from "../recordingActions";
import { initialNames, namesToSave, readCount, recordingHeading, sampleOf, speakersWritten } from "./speakersModel";

interface Options {
  /** 声の見本を鳴らす（ノートの再生のバーで） */
  play: (audio: string, ms: number) => void;
  /** 人数を入れて分け直せるか（macOS 15 以上） */
  canRecount: boolean;
}

/** recordings はそのノートの録音（古い順。いちばん後ろがいまの録音で、人数を入れて分け直すのはそれだけ） */
export function openSpeakerNames(recordings: MeetingRecordingSummary[], options: Options): void {
  openDialog((close) => <SpeakerNamesDialog recordings={recordings} {...options} onClose={close} />);
}

function SpeakerNamesDialog({ recordings, play, canRecount, onClose }: { recordings: MeetingRecordingSummary[]; onClose: () => void } & Options) {
  const recording = recordings[recordings.length - 1];
  const named = recordings.filter((r) => r.speakers);
  const [names, setNames] = useState(() => Object.fromEntries(named.map((r) => [r.id, initialNames(r)])) as Record<number, Record<string, string>>);
  const [counts, setCounts] = useState({ mic: "", app: "" });
  const [error, setError] = useState<string | null>(null);
  const action = useAction<"names" | "recount">();
  // 録音ごとに付ける（話者の番号は録音ごと）。どれかで断られたら、そこで止めて理由を出す
  const save = () =>
    void action
      .run("names", async () => {
        for (const r of named) {
          const body = { names: namesToSave(r.speakers?.labels ?? [], names[r.id] ?? {}) };
          await meetingRecordingApi("PUT /api/meeting-recordings/:recordingId/speakers", { params: { recordingId: r.id }, body });
        }
      })
      .then(onClose, (e: unknown) => setError(errorMessage(e)));
  const hasApp = recording.source.kind !== "none";
  const recount = () => {
    const mic = readCount(counts.mic);
    const app = hasApp ? readCount(counts.app) : null;
    if (mic === "invalid" || app === "invalid") return setError("人数は 1〜20 で入れてください（空なら任せます）");
    void action
      .run("recount", () => rediarize(recording.id, { mic, app }))
      .then(onClose, (e: unknown) => setError(errorMessage(e)));
  };
  return (
    <Dialog
      title="話者の名前"
      size={460}
      // 名前か人数を書いたら、外側を押した・画面を替えただけでは閉じない
      closeOnBackdrop={!speakersWritten(named, names, counts)}
      onClose={onClose}
      onSubmit={save}
      actions={<DialogActions onCancel={onClose} submit={{ label: "名前を付ける", busyLabel: "付けています…", busy: action.busy === "names", disabled: action.busy !== null }} />}
    >
      <p className="field-help">名前はノートの「話者 1: 」などと置き換わります。空の欄は番号のままにします。</p>
      {named.map((r) => (
        <div key={r.id} className="meeting-recording-speakers">
          {named.length > 1 && <h4 className="meeting-recording-speakers-heading">{recordingHeading(recordings.indexOf(r))}</h4>}
          {(r.speakers?.labels ?? []).map((label) => {
            const sample = sampleOf(r, label);
            const value = names[r.id]?.[label] ?? "";
            return (
              <label key={label} className="meeting-recording-speaker">
                <span>{label}</span>
                <input type="text" value={value} placeholder="名前" onChange={(e) => setNames({ ...names, [r.id]: { ...names[r.id], [label]: e.target.value } })} />
                {sample && <IconButton icon={Play} iconSize={14} label={`${named.length > 1 ? `${recordingHeading(recordings.indexOf(r))}の` : ""}${label}の声の見本を鳴らす`} onClick={() => play(sample.audio, sample.ms)} />}
              </label>
            );
          })}
        </div>
      ))}
      {canRecount && (
        <fieldset className="meeting-recording-recount">
          <legend>人数を入れて分け直す</legend>
          <p className="field-help">
            1 つの側で 5 人以上話したときなど、取り違えがあれば側ごとの人数を入れて分け直します（空の側は任せます）。
            {named.length > 1 && `分け直すのは${recordingHeading(recordings.length - 1)}です。`}
          </p>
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
