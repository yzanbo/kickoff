// 録音のノートへの後からの書き込み: いまのファイルに操作を当てて書き、操作と当てたあとの指紋を DB に残し、開いている編集へ知らせる。
// 書く間に利用者が保存したら（指紋が違う）、読み直して当て直す（操作は繰り返しても同じなので、二重にならない）。
// ⌘S が指紋で断られるときは、利用者が開いたときの指紋より後の操作を、利用者の文に当て直して保存させる（409 にしない）
import { applyNoteOp, applyNoteOps, type MeetingNoteOp } from "@shared/meetingRecording/noteOps";
import type { MeetingRecordingPlace } from "@shared/meetingRecording/types";
import type { NoteArea } from "@shared/notes/areas";
import type { BusEvent } from "@shared/foundation/contract";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { Conflict, NotFound } from "@/foundation/core/errors";
import type { NoteSaveConflict, NotesApi } from "@/features/notes/core/index";
import type { ResolvedPlace } from "./notePlace";
import type { AppendMeta, RecordingRow, RecordingStore, StoredOp } from "./store";

/** ノートが消えていて書けなかった操作の指紋（表の CHECK で空にできないため） */
const MISSING = "missing";
/** 書く間に保存が重なったときに、読み直して当て直す回数 */
const RETRIES = 3;

/** ノートの欄とプロジェクトから、録音の置き場所の形にする（共通のノートのプロジェクトは common） */
export function placeOfNote(project: Project, area: NoteArea): MeetingRecordingPlace {
  if (area === "ai_hidden") return { kind: "hidden", project_id: project.id };
  return isCommonProject(project) ? { kind: "common" } : { kind: "notes", project_id: project.id };
}

/** 書きかけ（元の指紋 base）に当て直す操作: 元の指紋で終わる操作より後のもの（元の指紋が分からなければ null = 当て直さない） */
export function opsAfter(ops: readonly StoredOp[], base: string): MeetingNoteOp[] | null {
  // 新しいほうから探す（元の指紋で終わる操作の後、または元の指紋に当てた操作から）
  for (let i = ops.length - 1; i >= 0; i--) {
    if (ops[i].fingerprint === base) return ops.slice(i + 1).map((o) => o.op);
    if (ops[i].base === base) return ops.slice(i).map((o) => o.op);
  }
  return null;
}

export interface NoteWriterDeps {
  store: RecordingStore;
  notes: Pick<NotesApi, "areaFiles">;
  resolve(place: MeetingRecordingPlace): ResolvedPlace;
  publish(e: BusEvent): void;
}

export function createNoteWriter(d: NoteWriterDeps) {
  /** 録音ごとに 1 つずつ当てる（順を入れ替えない） */
  const chains = new Map<number, Promise<void>>();
  /** いまコア自身が書いている中身（自分の書き込みが断られたときに、当て直しの登録先が上書きしないように） */
  const writing = new Set<string>();

  async function applyNow(row: RecordingRow, op: MeetingNoteOp, meta: AppendMeta | null): Promise<void> {
    const place = d.resolve(row.place);
    const files = d.notes.areaFiles;
    for (let attempt = 0; ; attempt++) {
      let current: { content: string; hash: string };
      try {
        current = await files.read(place.project, place.area, row.note_path);
      } catch (e) {
        if (!(e instanceof NotFound)) throw e;
        // ノートを消された（Finder など）: 書かずに操作だけ残す（話者を分け直すときに発言を読むため）
        d.store.ops.add(row.id, op, null, meta, MISSING);
        return;
      }
      const next = applyNoteOp(current.content, op);
      if (next === current.content) {
        d.store.ops.add(row.id, op, current.hash, meta, current.hash);
        return;
      }
      writing.add(next);
      try {
        const saved = await files.write(place.project, place.area, row.note_path, next, current.hash);
        d.store.ops.add(row.id, op, current.hash, meta, saved.hash);
        d.publish({ type: "meeting_recording_note_op", project_id: place.project.id, area: place.area, path: row.note_path, op, base: current.hash, fingerprint: saved.hash });
        return;
      } catch (e) {
        if (!(e instanceof Conflict) || attempt >= RETRIES) throw e;
      } finally {
        writing.delete(next);
      }
    }
  }

  return {
    /** 操作を当てる（録音ごとに順に。失敗は投げる） */
    apply(row: RecordingRow, op: MeetingNoteOp, meta: AppendMeta | null = null): Promise<void> {
      const run = (chains.get(row.id) ?? Promise.resolve()).catch(() => {}).then(() => applyNow(row, op, meta));
      chains.set(row.id, run);
      return run;
    },
    /** 当て終えるのを待つ */
    settled: (id: number) => (chains.get(id) ?? Promise.resolve()).catch(() => {}),
    /** ⌘S が指紋で断られたときの当て直し（notes の addSaveMerge に登録する。録音のノートでなければ null） */
    merge(e: NoteSaveConflict): string | null {
      if (writing.has(e.content)) return null;
      for (const row of d.store.ofNote(placeOfNote(e.project, e.area), e.path)) {
        const ops = opsAfter(d.store.ops.of(row.id), e.baseHash);
        if (ops) return applyNoteOps(e.content, ops);
      }
      return null;
    },
    /** 閉じている間の書きかけ（元の指紋 base）に当て直す操作と、当てたあとのファイルの指紋（つながりが分からなければ ops は null） */
    after(place: MeetingRecordingPlace, notePath: string, base: string): { ops: MeetingNoteOp[] | null; to: string | null } {
      for (const row of d.store.ofNote(place, notePath)) {
        const stored = d.store.ops.of(row.id);
        const ops = opsAfter(stored, base);
        // ノートが消えていて書けなかった操作のあとは、当てたあとのファイルがない
        const last = stored.at(-1)?.fingerprint ?? null;
        if (ops) return { ops, to: last === MISSING ? null : last };
      }
      return { ops: null, to: null };
    },
    /** 書きかけを保存した・捨てた: 残る書きかけの元の指紋より前の操作を消す（null = 書きかけがない。いちばん新しい操作だけを残す） */
    settle(place: MeetingRecordingPlace, notePath: string, fingerprint: string | null): void {
      for (const row of d.store.ofNote(place, notePath)) {
        const ops = d.store.ops.of(row.id);
        const keep = fingerprint === null ? ops.at(-1) : ops.findLast((o) => o.fingerprint === fingerprint || o.base === fingerprint);
        if (keep) d.store.ops.deleteBefore(row.id, keep.id);
      }
    },
  };
}

export type NoteWriter = ReturnType<typeof createNoteWriter>;
