// 録音のノートの見出しの下の行（notes の登録先 noteAddons の Banner）: いまの様子の行（BannerMain）と、気づいてほしい状態の黄色の行（BannerAlerts）。
// 何を出すかは bannerModel、ここは押したときの動きだけ。録音のノートでなければ何も描かない
import "./RecordingBanner.css";
import { errorMessage } from "@shared/foundation/errors";
import { afterStopWork, leadRecording } from "@shared/meetingRecording/noteRecordings";
import { TICK_SECOND, useNow } from "@/foundation/ui/hooks/useNow";
import { alert } from "@/foundation/ui/kit/ask";
import { useNoteQueue } from "@/features/chat/ui";
import { answerContinue, markResultSeen, openPrivacy, recordContinuation, rediarize, retranscribe, stopRecording } from "@/features/meetingRecording/ui/recordingActions";
import { allRecordings } from "@/features/meetingRecording/ui/statusModel";
import { useMeetingRecordingStatus, useNoteRecordings } from "@/features/meetingRecording/ui/store";
import type { NoteBannerProps } from "@/features/notes/ui";
import { BannerAlerts } from "./BannerAlerts";
import type { RunBannerAction } from "./BannerButtons";
import { BannerMain } from "./BannerMain";
import { bannerOf, SUMMARY_REQUEST } from "./bannerModel";
import { openSpeakerNames } from "./SpeakerNamesDialog";

export function RecordingBanner({ projectId, area, path, askChat, play }: NoteBannerProps) {
  const recordings = useNoteRecordings(projectId, area, path);
  const all = recordings ? allRecordings(recordings) : [];
  const recording = leadRecording([...all].reverse());
  const status = useMeetingRecordingStatus().data;
  const working = recording !== null && afterStopWork(recording) !== null;
  const queue = useNoteQueue(projectId, path, working && askChat !== null);
  const now = useNow(recording?.state === "recording" || recording?.diarizing_since ? TICK_SECOND : null);
  if (!recording) return null;
  const { main, alerts } = bannerOf(recording, { now, canAsk: askChat !== null, current: status?.current ?? null, queue });

  const run: RunBannerAction = (kind) => {
    switch (kind) {
      case "stop":
        return stopRecording();
      case "keep":
        return answerContinue();
      case "privacy":
        return openPrivacy("system_audio");
      case "name":
        return openSpeakerNames(all, { play, canRecount: status?.can_recount ?? false });
      case "retranscribe":
        return retranscribe(recording.id);
      case "resume":
        return void recordContinuation(recording.id);
      case "rediarize":
        // 人数は任せて分け直す（人数を入れて分け直すのは話者の名前の欄）
        return void rediarize(recording.id, { mic: null, app: null }).catch((e: unknown) => alert("話者を分け直せませんでした", errorMessage(e)));
      case "summarize":
        askChat?.(SUMMARY_REQUEST);
        // 見終えたことを残せなくても、済んだ知らせがもう一度出るだけなので止めない
        return void markResultSeen(recording.id).catch(() => {});
      case "dismiss":
        return void markResultSeen(recording.id).catch((e: unknown) => alert("知らせを閉じられませんでした", errorMessage(e)));
    }
  };
  return (
    <>
      <BannerMain main={main} run={run} />
      <BannerAlerts alerts={alerts} run={run} />
    </>
  );
}
