// 会議の録音を始める・止める（ノートの欄のボタン・⌘K の行から）。準備が足りなければ始めずに理由と設定を案内し、始めたら録音のノートを開く
import { errorMessage } from "@shared/foundation/errors";
import { MICROPHONE_DENIED_TEXT, type PrivacyPane } from "@shared/meetingRecording/alerts";
import type { MeetingRecordingPlace, MeetingRecordingSource, MeetingRecordingStatus, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { MEETING_RECORDING_SECTION_NAME } from "@shared/meetingRecording/settingsNames";
import type { NoteArea } from "@shared/notes/areas";
import { alert, confirm } from "@/foundation/ui/kit/ask";
import { open } from "@/foundation/ui/navigation/open";
import { openSettings } from "@/features/settings/ui";
import { meetingRecordingApi } from "./api";
import { meetingRecordingStatusStore } from "./store";

/** 準備が足りないとき: 理由を出し、設定の「会議の録音」を開けるようにする（準備と方法の変更はそこでするため） */
async function explainUnready(reason: string): Promise<void> {
  const ok = await confirm({ title: "会議の録音を始められません", message: `${reason}\n\n準備と方法の変更は、設定の「会議の録音」でできます。`, confirmLabel: "設定を開く" });
  if (ok) openSettings(MEETING_RECORDING_SECTION_NAME.id);
}

/**
 * 録り始める前の確かめ: 準備が足りなければ理由と設定への案内を出し、その案内を閉じるまでの Promise を返す。
 * 足りている・状態がまだ届いていなければ null（進めてよい。足りなければコアが断り、その理由を出す）
 */
export function explainIfUnready(status: MeetingRecordingStatus | undefined = meetingRecordingStatusStore.get().data): Promise<void> | null {
  if (!status || status.ready) return null;
  return explainUnready(status.reason ?? "準備ができていません");
}

/**
 * 録り始めて、録音のノートを開く。note はノートを開くプロジェクトと置き場（共通のノートは共通のプロジェクト）。
 * 録り始めた・失敗したかを返す（失敗はダイアログで知らせ済み）
 */
export async function startRecording(place: MeetingRecordingPlace, source: MeetingRecordingSource, note: { projectId: number; area: NoteArea }): Promise<boolean> {
  const unready = explainIfUnready();
  if (unready) {
    await unready;
    return false;
  }
  try {
    const recording = await meetingRecordingApi("POST /api/meeting-recording/start", { body: { place, source } });
    open({ kind: "note", projectId: note.projectId, area: note.area, path: recording.note_path });
    return true;
  } catch (e) {
    await explainStartFailure(errorMessage(e));
    return false;
  }
}

/** 録り始められなかった理由を出す（マイクの許可がなければ、システム設定のマイクを開けるようにする） */
async function explainStartFailure(message: string): Promise<void> {
  if (!message.startsWith(MICROPHONE_DENIED_TEXT)) return alert("会議の録音を始められませんでした", message);
  const ok = await confirm({ title: "会議の録音を始められませんでした", message, confirmLabel: "システム設定を開く" });
  if (ok) openPrivacy("microphone");
}

/** システム設定の許可の項目を開く（開くのはメイン） */
export function openPrivacy(pane: PrivacyPane): void {
  meetingRecordingApi("POST /api/meeting-recording/open-privacy", { body: { pane } }).catch((e: unknown) => alert("システム設定を開けませんでした", errorMessage(e)));
}

/** 止め忘れ・会議の終わりの問いに「続ける」と答える */
export function answerContinue(): void {
  meetingRecordingApi("POST /api/meeting-recording/continue").catch((e: unknown) => alert("会議の録音を続けられませんでした", errorMessage(e)));
}

/** 止まった録音と同じノートの続きに録る（ノートはもう開いている） */
export async function recordContinuation(recordingId: number): Promise<void> {
  const unready = explainIfUnready();
  if (unready) return unready;
  try {
    await meetingRecordingApi("POST /api/meeting-recordings/:recordingId/continuation", { params: { recordingId: String(recordingId) } });
  } catch (e) {
    await explainStartFailure(errorMessage(e));
  }
}

/** 起こせなかった区切りを起こし直す（済んだことは録音の様子の知らせで届く） */
export function retranscribe(recordingId: number): void {
  meetingRecordingApi("POST /api/meeting-recordings/:recordingId/retranscribe", { params: { recordingId: String(recordingId) } }).catch((e: unknown) =>
    alert("起こし直せませんでした", errorMessage(e)),
  );
}

/** 話者を分け直す（counts は側ごとの人数。null の側は任せる）。断られたら投げる（出し方は呼ぶ側が決める） */
export function rediarize(recordingId: number, counts: { mic: number | null; app: number | null }): Promise<MeetingRecordingSummary> {
  return meetingRecordingApi("POST /api/meeting-recordings/:recordingId/diarize", { params: { recordingId: String(recordingId) }, body: { counts } });
}

/** 済んだ知らせ（上の行の緑・黄）を見終えたと残す。同じノートの録音すべてに付く（失敗は投げる: 閉じるときだけ知らせるため） */
export async function markResultSeen(recordingId: number): Promise<void> {
  await meetingRecordingApi("POST /api/meeting-recordings/:recordingId/seen", { params: { recordingId: String(recordingId) } });
}

/** 録音を止める（止めたことは録音の様子の知らせで届く） */
export function stopRecording(): void {
  meetingRecordingApi("POST /api/meeting-recording/stop").catch((e: unknown) => alert("会議の録音を止められませんでした", errorMessage(e)));
}
