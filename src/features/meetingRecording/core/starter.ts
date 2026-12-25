// 録り始める: 新しい録音のノートに録る（start）と、止まった録音と同じノートの続きに録る（continuation。「続きを録る」と、録音のコマンドが落ちたあとの起こし直し）。
// どちらも録音の行を作ってからメインに録音のコマンドを起こしてもらい、起こせなければ行を消す（録った音の行き先のない行を残さない）
import { randomBytes } from "node:crypto";
import { errorMessage } from "@shared/foundation/errors";
import { RECORDING_NOTE_FOLDER, recordingNoteTemplate } from "@shared/meetingRecording/transcript";
import type { AppSettings } from "@shared/foundation/contract/settings";
import type { MeetingRecordingPlace, MeetingRecordingSource } from "@shared/meetingRecording/types";
import type { Kernel } from "@/foundation/core/kernel";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { TimedOptions, VoiceApi } from "@/features/voice/core/index";
import type { NotesApi } from "@/features/notes/core/index";
import type { MeetingRecordingHost } from "./host";
import { RECORDING_FOLDER_LABEL } from "@shared/meetingRecording/pathNames";
import { audioNameFor, recordingNotePath, recordingStamp, recordingTitle, type ResolvedPlace } from "./notePlace";
import type { NoteWriter } from "./noteWriter";
import type { RecordingRow, RecordingStore } from "./store";

export interface StarterDeps {
  k: Kernel;
  store: RecordingStore;
  writer: NoteWriter;
  voice: VoiceApi;
  notes: Pick<NotesApi, "areaFiles">;
  resolve(place: MeetingRecordingPlace): ResolvedPlace;
  host: MeetingRecordingHost | null;
  /** 守り（AI に書かせない・人の移動とゴミ箱を断る）を表から引き直す。録音の行を足したら、ノートを作る前に待つ（守りの前に動かされないように） */
  refreshHeld(): Promise<void>;
  /** 新しい録音のノートを作れない理由（作れるなら null。上の機能が登録する） */
  startHeld(projectId: number): string | null;
}

/** 設定の録音の方法・言語・モデル（録り始める・録り始められるかの確かめで同じ値にする） */
export const timedOptionsOf = (s: Pick<AppSettings, "meeting_recording_method" | "meeting_recording_language" | "meeting_recording_model">) =>
  ({ method: s.meeting_recording_method, language: s.meeting_recording_language, model: s.meeting_recording_model }) satisfies TimedOptions;

/** 録り始める前の確かめ（使えない起動・録音中・方法の準備）。録音の方法・言語・モデルを返す */
async function readyOptions(d: StarterDeps) {
  if (!d.host) throw new Conflict("この起動では会議の録音を使えません（Kickoff のアプリから使ってください）");
  if (d.store.current()) throw new Conflict("会議の録音中です。止めてから始めてください");
  const opts = timedOptionsOf(d.k.settings.get());
  const reason = await d.voice.timedUnreadyReason(opts);
  if (reason) throw new Invalid(reason);
  return opts;
}

const newRecorderId = (at: Date) => `${recordingStamp(at).replace(/\D/g, "")}-${randomBytes(3).toString("hex")}`;
/** 録音の区切りの置き場の名前か（同じ場所にあるログのフォルダなどと見分ける） */
export const isRecorderId = (name: string): boolean => /^\d+-[0-9a-f]{6}$/.test(name);

/** 録音のコマンドを起こしてもらう（起こせなければ行を消して投げる） */
async function spawnFor(d: StarterDeps, row: RecordingRow, place: ResolvedPlace): Promise<number> {
  const dir = await d.notes.areaFiles.dir(place.project, place.area);
  const spawned = await d.host!.spawn({ id: row.recorder_id!, source: row.source, watch: [dir], place: place.label }).catch((e: unknown) => ({ ok: false as const, error: errorMessage(e) }));
  if (!spawned.ok) {
    d.store.delete(row.id);
    await d.refreshHeld();
    throw new Error(spawned.error);
  }
  return spawned.pid;
}

/** 新しい録音のノートを作って録り始める。stopNow はノートを作れなかったときに録音のコマンドを止める */
export async function startNew(d: StarterDeps, req: { place: MeetingRecordingPlace; source: MeetingRecordingSource }, stopNow: () => Promise<void>): Promise<{ row: RecordingRow; pid: number }> {
  const opts = await readyOptions(d);
  const place = d.resolve(req.place);
  const held = d.startHeld(place.project.id);
  if (held !== null) throw new Conflict(held);
  const at = new Date(d.k.clock.now());
  const notePath = await recordingNotePath(at, (file) => d.notes.areaFiles.exists(place.project, place.area, file));
  // 録り逃さないように、録音のフォルダが消えていても聞かずに作る
  const gone = await d.notes.areaFiles.folderGone(place.project, place.area, RECORDING_NOTE_FOLDER);
  let row = d.store.insert({ place: req.place, note_path: notePath, ...opts, source: req.source, recorder_id: newRecorderId(at) });
  row = d.store.update(row.id, { audio_files: [{ name: audioNameFor(notePath, 0), duration_ms: null, offset_ms: 0 }] }) ?? row;
  await d.refreshHeld();
  const pid = await spawnFor(d, row, place);
  try {
    await d.notes.areaFiles.create(place.project, place.area, notePath, recordingNoteTemplate(recordingTitle(at)));
    await d.writer.apply(row, { kind: "created" });
  } catch (e) {
    // ノートを作れなければ録らない（録った音の行き先がない）
    await stopNow();
    d.store.delete(row.id);
    await d.refreshHeld();
    throw e;
  }
  if (gone) d.host?.notify(`元の「${RECORDING_FOLDER_LABEL}」のフォルダが見つかりません`, `${place.label}に新しいフォルダを作って録音しています。元のフォルダを戻すときは、先に新しいフォルダの中身を移してください。`);
  d.k.settings.update({ meeting_recording_last_place: req.place, meeting_recording_last_source: req.source });
  return { row, pid };
}

/**
 * 止まった録音（prev。そのノートでいちばん新しい録音）と同じノートの続きに、同じ音で録り始める。音声は次のファイル（-続き2.m4a）で、
 * 行の先頭の時刻は前の音声の長さを足す。prevDurationMs は前の音声の長さ（まだまとめていない落ちたあとは、録れた区切りの終わり）
 */
export async function startContinuation(d: StarterDeps, prev: RecordingRow, prevDurationMs: number): Promise<{ row: RecordingRow; pid: number }> {
  const opts = await readyOptions(d);
  const newest = d.store.ofNote(prev.place, prev.note_path)[0];
  if (newest && newest.id !== prev.id) throw new Conflict("このノートには、もっと新しい続きがあります");
  const place = d.resolve(prev.place);
  if (!(await d.notes.areaFiles.exists(place.project, place.area, prev.note_path))) throw new Conflict("録音のノートが見つかりません（動かしたか消したため）");
  const files = d.store.ofNote(prev.place, prev.note_path).flatMap((r) => r.audio_files);
  const last = prev.audio_files.at(-1);
  const offset = (last?.offset_ms ?? 0) + prevDurationMs;
  let row = d.store.insert({ place: prev.place, note_path: prev.note_path, ...opts, source: prev.source, recorder_id: newRecorderId(new Date(d.k.clock.now())) });
  row = d.store.update(row.id, { audio_files: [{ name: audioNameFor(prev.note_path, files.length), duration_ms: null, offset_ms: offset }] }) ?? row;
  await d.refreshHeld();
  const pid = await spawnFor(d, row, place);
  // 区切りを足す所の頭に、作った直後の指紋を残す（書きかけに当て直す操作を、この録音の操作から選べるように）
  await d.writer.apply(row, { kind: "created" });
  return { row, pid };
}
