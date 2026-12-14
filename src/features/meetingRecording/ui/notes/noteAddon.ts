// notes の登録先 noteAddons への会議の録音の実装: 欄の「会議の録音を始める」・録音のノートの上の行・書かせない間と鳴らせない間・
// 後からの書き込み（SSE の meeting_recording_note_op）を開いている編集へ渡す・書きかけを片付けたらコアへ知らせる（note-settled）
import { applyNoteOp } from "@shared/meetingRecording/noteOps";
import { useServerEvent } from "@/foundation/ui/api/events";
import type { NoteAddon, NoteAddonState, NotePatch, NoteRef } from "@/features/notes/ui";
import { meetingRecordingApi } from "../api";
import { knownNoteRecording, useNoteRecording } from "../store";
import { lockOf, playBlockOf } from "./bannerModel";
import { RecordButton } from "./RecordButton";
import { RecordingBanner } from "./RecordingBanner";

function useNote(note: NoteRef, onPatch: (patch: NotePatch) => void): NoteAddonState {
  const recording = useNoteRecording(note.projectId, note.area, note.path);
  useServerEvent("meeting_recording_note_op", (e) => {
    if (e.project_id !== note.projectId || e.area !== note.area || e.path !== note.path) return;
    onPatch({ edit: (text) => applyNoteOp(text, e.op), from: e.base, to: e.fingerprint });
  });
  return { lock: lockOf(recording), playBlock: playBlockOf(recording) };
}

/**
 * 書きかけを保存した・捨てた・後からの書き込みを当てた: 録音のノートのときだけコアへ知らせる（それより古い操作を消すため。
 * 届かなくても、コアが要らなくなった操作を持ち続けるだけなので、失敗は黙って捨てる）
 */
function settled(note: NoteRef, fingerprint: string | null): void {
  if (!knownNoteRecording(note.projectId, note.area, note.path)) return;
  meetingRecordingApi("POST /api/meeting-recording/note-settled", { body: { project_id: note.projectId, area: note.area, path: note.path, fingerprint } }).catch(() => {});
}

export const meetingRecordingNoteAddon: NoteAddon = { SectionTool: RecordButton, Banner: RecordingBanner, useNote, settled };
