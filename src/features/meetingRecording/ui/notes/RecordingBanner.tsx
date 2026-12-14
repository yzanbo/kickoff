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
import { stopRecording } from "../recordingActions";
import { useMeetingRecordingStatus, useNoteRecording } from "../store";
import { bannerOf, SUMMARY_REQUEST } from "./bannerModel";
import { openSpeakerNames } from "./SpeakerNamesDialog";

export function RecordingBanner({ projectId, area, path, askChat, play }: NoteBannerProps) {
  const recording = useNoteRecording(projectId, area, path);
  const canRecount = useMeetingRecordingStatus().data?.can_recount ?? false;
  useTicker(recording?.state === "recording" ? TICK_SECOND : null);
  if (!recording) return null;
  const banner = bannerOf(recording, Date.now(), area === "ai_hidden");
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
      </span>
      {recording.state === "diarizing" && (
        <button type="button" className="link-button" onClick={openLicenses}>
          ライセンス
        </button>
      )}
      {banner.canStop && (
        <button type="button" className="btn" data-size="sm" onClick={stopRecording}>
          会議の録音を止める
        </button>
      )}
      {banner.canName && (
        <button type="button" className="btn" data-size="sm" onClick={() => openSpeakerNames(recording, { play, canRecount })}>
          話者の名前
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
