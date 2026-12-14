// notes の登録先 noteAddons への会議の録音の実装: 欄の「会議の録音を始める」・録音のノートの上の行・書かせない間と鳴らせない間・
// 後からの書き込み（SSE の meeting_recording_note_op）を開いている編集へ渡す・書きかけを片付けたらコアへ知らせる（note-settled）・
// 閉じている間の書きかけに、その間の後からの書き込みを当て直す（ops-after）
import { applyNoteOp, applyNoteOps } from "@shared/meetingRecording/noteOps";
import { useServerEvent } from "@/foundation/ui/api/events";
import type { NoteAddon, NoteAddonState, NotePatch, NoteRef } from "@/features/notes/ui";
import { meetingRecordingApi } from "../api";
import { knownNoteRecording, useNoteRecordings } from "../store";
import { nextAudioOf } from "../statusModel";
import { lockOf, playBlockOf } from "./bannerModel";
import { RecordButton } from "./RecordButton";
import { RecordingBanner } from "./RecordingBanner";

function useNote(note: NoteRef, onPatch: (patch: NotePatch) => void): NoteAddonState {
  const recordings = useNoteRecordings(note.projectId, note.area, note.path);
  const recording = recordings === undefined ? undefined : (recordings?.recording ?? null);
  useServerEvent("meeting_recording_note_op", (e) => {
    if (e.project_id !== note.projectId || e.area !== note.area || e.path !== note.path) return;
    onPatch({ edit: (text) => applyNoteOp(text, e.op), from: e.base, to: e.fingerprint });
  });
  return { lock: lockOf(recording), playBlock: playBlockOf(recording), nextAudio: (audio) => nextAudioOf(recordings, audio) };
}

/**
 * 書きかけを保存した・捨てた・後からの書き込みを当てた: 録音のノートのときだけコアへ知らせる（それより古い操作を消すため。
 * 届かなくても、コアが要らなくなった操作を持ち続けるだけなので、失敗は黙って捨てる）
 */
function settled(note: NoteRef, fingerprint: string | null): void {
  if (!knownNoteRecording(note.projectId, note.area, note.path)) return;
  meetingRecordingApi("POST /api/meeting-recording/note-settled", { body: { project_id: note.projectId, area: note.area, path: note.path, fingerprint } }).catch(() => {});
}

/** 閉じている間の書きかけに当て直す操作（録音のノートでない・つながりが分からない・読めなければ null = 書きかけはそのまま conflict で戻る） */
async function restore(note: NoteRef, draftBase: string): Promise<NotePatch | null> {
  const query = { project_id: note.projectId, area: note.area, path: note.path, fingerprint: draftBase };
  const got = await meetingRecordingApi("GET /api/meeting-recording/ops-after", { query }).catch(() => null);
  const ops = got?.ops;
  if (!ops || ops.length === 0 || !got.to) return null;
  return { edit: (text) => applyNoteOps(text, ops), from: draftBase, to: got.to };
}

export const meetingRecordingNoteAddon: NoteAddon = { SectionTool: RecordButton, Banner: RecordingBanner, useNote, settled, restore };
