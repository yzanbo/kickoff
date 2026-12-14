// 録音のノートの見出しの下の行（notes の登録先 noteAddons の Banner）: 録音の様子（経過・保存中・話者を付けている・済んだ）と、
// 止める・話者の名前・話者を分け直す・AI でまとめる。録音のノートでなければ何も描かない
import "./RecordingBanner.css";
import { errorMessage } from "@shared/foundation/errors";
import { TICK_SECOND, useTicker } from "@/foundation/ui/hooks/useTicker";
import { alert } from "@/foundation/ui/kit/ask";
import { Notice } from "@/foundation/ui/kit/Notice";
import type { NoteBannerProps } from "@/features/notes/ui";
import { meetingRecordingApi } from "../api";
import { openLicenses } from "../LicensesDialog";
import { answerContinue, openPrivacy, recordContinuation, retranscribe, stopRecording } from "../recordingActions";
import { useMeetingRecordingStatus, useNoteRecordings } from "../store";
import { allRecordings } from "../statusModel";
import { bannerOf, SUMMARY_REQUEST } from "./bannerModel";
import { openSpeakerNames } from "./SpeakerNamesDialog";

export function RecordingBanner({ projectId, area, path, askChat, play }: NoteBannerProps) {
  const recordings = useNoteRecordings(projectId, area, path);
  const recording = recordings?.recording;
  const status = useMeetingRecordingStatus().data;
  const canRecount = status?.can_recount ?? false;
  useTicker(recording?.state === "recording" ? TICK_SECOND : null);
  if (!recordings || !recording) return null;
  const banner = bannerOf(recording, Date.now(), area === "ai_hidden", (status?.current ?? null) !== null && status?.current?.id !== recording.id);
  const rediarize = () =>
    meetingRecordingApi("POST /api/meeting-recordings/:recordingId/diarize", { params: { recordingId: String(recording.id) }, body: { counts: { mic: null, app: null } } }).catch((e: unknown) =>
      alert("話者を分け直せませんでした", errorMessage(e)),
    );
  const summarize = banner.summarize;
  return (
    <Notice look="full" className="meeting-recording-banner" data-tone={banner.tone} role="status">
      <span className="meeting-recording-banner-text">
        {banner.text}
        {banner.stopped && <span className="meeting-recording-banner-stopped">（{banner.stopped}）</span>}
        {banner.question && <span className="meeting-recording-banner-alert">{banner.question}</span>}
        {banner.notices.map((n) => (
          <span key={n.id} className="meeting-recording-banner-alert">
            {n.text}
            {n.privacy && (
              <button type="button" className="link-button" onClick={() => openPrivacy("system_audio")}>
                Mac の音の許可を開く
              </button>
            )}
          </span>
        ))}
      </span>
      {recording.state === "diarizing" && (
        <button type="button" className="link-button" onClick={openLicenses}>
          ライセンス
        </button>
      )}
      {banner.question && (
        <button type="button" className="btn" data-size="sm" onClick={answerContinue}>
          会議の録音を続ける
        </button>
      )}
      {banner.canStop && (
        <button type="button" className="btn" data-size="sm" onClick={stopRecording}>
          会議の録音を止める
        </button>
      )}
      {banner.canName && (
        <button type="button" className="btn" data-size="sm" onClick={() => openSpeakerNames(allRecordings(recordings), { play, canRecount })}>
          話者の名前
        </button>
      )}
      {banner.retry > 0 && (
        <button type="button" className="btn" data-size="sm" onClick={() => retranscribe(recording.id)}>
          起こし直す（{banner.retry} か所）
        </button>
      )}
      {banner.canContinue && (
        <button type="button" className="btn" data-size="sm" onClick={() => void recordContinuation(recording.id)}>
          続きを録る
        </button>
      )}
      {banner.canRediarize && (
        <button type="button" className="btn" data-size="sm" onClick={() => void rediarize()}>
          話者を分け直す
        </button>
      )}
      {summarize !== "hidden" && askChat && (
        <button type="button" className="btn" data-size="sm" disabled={summarize.blocked !== null} data-tip={summarize.blocked ?? undefined} onClick={() => askChat(SUMMARY_REQUEST)}>
          AI でまとめる
        </button>
      )}
    </Notice>
  );
}
