// 会議の録音を始める・止める（ノートの欄のボタン・⌘K の行から）。準備が足りなければ始めずに理由と設定を案内し、始めたら録音のノートを開く
import { errorMessage } from "@shared/foundation/errors";
import { MICROPHONE_DENIED_TEXT, type PrivacyPane } from "@shared/meetingRecording/alerts";
import type { MeetingRecordingPlace, MeetingRecordingSource } from "@shared/meetingRecording/types";
import { MEETING_RECORDING_SECTION_NAME } from "@shared/meetingRecording/settingsNames";
import type { NoteArea } from "@shared/notes/areas";
import { alert, confirm } from "@/foundation/ui/kit/ask";
import { open } from "@/foundation/ui/navigation/open";
import { openSettings } from "@/features/settings/ui";
import { meetingRecordingApi } from "./api";
import { meetingRecordingStatusStore } from "./store";

/** 準備が足りないとき: 理由を出し、設定の「会議の録音」を開けるようにする（Q10b。録音と文字起こしはそろえる） */
export async function explainUnready(reason: string): Promise<void> {
  const ok = await confirm({ title: "会議の録音を始められません", message: `${reason}\n\n準備と方法の変更は、設定の「会議の録音」でできます。`, confirmLabel: "設定を開く" });
  if (ok) openSettings(MEETING_RECORDING_SECTION_NAME.id);
}

/**
 * 録り始めて、録音のノートを開く。note はノートを開くプロジェクトと置き場（共通のノートは共通のプロジェクト）。
 * 録り始めた・失敗したかを返す（失敗はダイアログで知らせ済み）
 */
export async function startRecording(place: MeetingRecordingPlace, source: MeetingRecordingSource, note: { projectId: number; area: NoteArea }): Promise<boolean> {
  const status = meetingRecordingStatusStore.get().data;
  if (status && !status.ready) {
    await explainUnready(status.reason ?? "準備ができていません");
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
  const status = meetingRecordingStatusStore.get().data;
  if (status && !status.ready) return explainUnready(status.reason ?? "準備ができていません");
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

/** 録音を止める（止めたことは録音の様子の知らせで届く） */
export function stopRecording(): void {
  meetingRecordingApi("POST /api/meeting-recording/stop").catch((e: unknown) => alert("会議の録音を止められませんでした", errorMessage(e)));
}
