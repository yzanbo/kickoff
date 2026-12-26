// 録音のノートを Kickoff の中で動かす・名前を変える・ゴミ箱に入れるとき（notes の登録先 addCompanions）: 組の音声（1 本目と続き）を一緒にし、
// 動かしたら表の置き場所・ノートのパス・音声の名前と、本文の時刻のリンクを付け替える（話者の情報が付いていくように）。Finder での操作は付いてこない。
// 録音中・話者を付けている間は、notes のルートと AI のツールが書かせない間（addWriteHold）として先に断るので、ここに来るのは済んだ録音だけ
import { baseName, isUnder, parentPath, remapPrefix } from "@shared/foundation/path";
import { audioPathFor, RECORDING_NOTE_FOLDER, relinkAudio } from "@shared/meetingRecording/transcript";
import type { NoteArea } from "@shared/notes/areas";
import type { Project } from "@shared/projects/types";
import type { NoteCompanionSource, NoteFollowMoved, NotesApi } from "@/features/notes/core/index";
import { placeOfNote } from "./notePlace";
import type { RecordingRow, RecordingStore } from "./store";

interface FollowDeps {
  store: RecordingStore;
  notes: Pick<NotesApi, "areaFiles">;
  /** 付け替えた録音を画面へ（SSE の meeting_recording） */
  changed(row: RecordingRow): void;
  warn(message: string, e: unknown): void;
}

/** 動かしたもの（from。ノートかフォルダなので空でない）の中のパスなら、行き先（to）での同じパス（中でなければ null） */
const movedPath = (file: string, from: string, to: string): string | null => (isUnder(file, from) ? remapPrefix(file, from, to) : null);

/**
 * 記録のうえで、録音のフォルダにあるはずのノート（Kickoff でゴミ箱に入れたものは除く）。
 * 印の付いたノートが元の場所にあれば、ゴミ箱から戻したとみなして印を外す（Kickoff・AI・Finder のどれで戻しても同じに扱える）
 */
export async function expectedRecordings(d: Pick<FollowDeps, "store" | "notes">, project: Project, area: NoteArea): Promise<string[]> {
  const place = placeOfNote(project, area);
  const expected: string[] = [];
  for (const { note_path, trashed } of d.store.notesIn(place, RECORDING_NOTE_FOLDER)) {
    if (trashed && !(await d.notes.areaFiles.exists(project, area, note_path))) continue;
    if (trashed) d.store.setTrashed(place, note_path, false);
    expected.push(note_path);
  }
  return expected;
}

export function noteCompanionSource(d: FollowDeps): NoteCompanionSource {
  /** 本文の時刻のリンクの音声を付け替える（名前の変わった音声だけ。読めない・ないノートは触らない） */
  async function relink(e: NoteFollowMoved["to"], notePath: string, renames: [from: string, to: string][]): Promise<void> {
    if (renames.length === 0) return;
    const file = await d.notes.areaFiles.read(e.project, e.area, notePath).catch(() => null);
    if (!file || file.binary || file.truncated) return;
    const next = renames.reduce((text, [from, to]) => relinkAudio(text, from, to), file.content);
    if (next !== file.content) await d.notes.areaFiles.write(e.project, e.area, notePath, next, file.hash);
  }

  /** ノート（かそれを含むフォルダ）を動かした: 置き場所・パスと、一緒に名前の変わった音声を付け替える */
  async function followNotes(e: NoteFollowMoved): Promise<void> {
    const toPlace = placeOfNote(e.to.project, e.to.area);
    for (const row of d.store.inPlace(placeOfNote(e.from.project, e.from.area))) {
      const notePath = movedPath(row.note_path, e.from.path, e.to.path);
      if (notePath === null) continue;
      const renames: [string, string][] = [];
      const audioFiles = row.audio_files.map((f) => {
        const moved = e.companions.find((c) => c.from === audioPathFor(row.note_path, f.name));
        const name = moved ? baseName(moved.to) : f.name;
        if (name !== f.name) renames.push([f.name, name]);
        return { ...f, name };
      });
      d.store.relocate(row.id, toPlace, notePath, audioFiles);
      for (const [from, to] of renames) d.store.ops.renameAudio(row.id, from, to);
      await relink(e.to, notePath, renames);
      const updated = d.store.get(row.id);
      if (updated) d.changed(updated);
    }
  }

  /** 音声だけを同じフォルダの中で名前を変えた: 表の名前と本文のリンクを付け替える（ほかのフォルダへ動かしたものは、ノートの隣という決まりから外れるので追わない） */
  async function followAudio(e: NoteFollowMoved): Promise<void> {
    const sameFolder = e.from.project.id === e.to.project.id && e.from.area === e.to.area && parentPath(e.from.path) === parentPath(e.to.path);
    if (!sameFolder) return;
    for (const row of d.store.inPlace(placeOfNote(e.from.project, e.from.area))) {
      const index = row.audio_files.findIndex((f) => audioPathFor(row.note_path, f.name) === e.from.path);
      if (index < 0) continue;
      const from = row.audio_files[index].name;
      const to = baseName(e.to.path);
      d.store.relocate(row.id, row.place, row.note_path, row.audio_files.map((f, i) => (i === index ? { ...f, name: to } : f)));
      d.store.ops.renameAudio(row.id, from, to);
      await relink(e.to, row.note_path, [[from, to]]);
      const updated = d.store.get(row.id);
      if (updated) d.changed(updated);
    }
  }

  return {
    of(note) {
      return d.store.ofNote(placeOfNote(note.project, note.area), note.path).flatMap((row) => row.audio_files.map((f) => audioPathFor(row.note_path, f.name)));
    },
    trashed: (note) => d.store.setTrashed(placeOfNote(note.project, note.area), note.path, true),
    async moved(e) {
      try {
        await followNotes(e);
        await followAudio(e);
      } catch (err) {
        d.warn(`動かした会議の録音のノート（${e.from.path} → ${e.to.path}）を付け替えられませんでした`, err);
      }
    },
  };
}
