// 引っ越しの記録（保存先の folder-move/record.json）。DB とは別に持つ: DB を前の控えに戻しても、ファイルがどこまで動いたかが分かるように。
// ノートのフォルダの実体のパスを鍵にする（DB を新しく始めると、同じフォルダのプロジェクトにも別の ID が付くため）
import fs from "node:fs/promises";
import path from "node:path";
import type { AreaMoves } from "@shared/folderMove/pathMap";
import { FOLDER_MOVE_FOLDER } from "@shared/folderMove/types";
import type { MovedArea } from "@shared/foundation/pathMoves";
import type { MoveStep } from "./steps";

const RECORD_FILE = "record.json";

/** 進み（moving = 動かし中 / moved = 動かし終えた / undoing = 戻し中 / undone = 戻した） */
export type MovePhase = "moving" | "moved" | "undoing" | "undone";

/** 置き場 1 つの、前の場所 → いまの場所 */
export interface AreaRecord {
  area: MovedArea;
  /** AI に見せないノートは、プロジェクトごとにフォルダが分かれる（ふつうのノートは null = このフォルダを使う全部のプロジェクト） */
  projectId: number | null;
  root: string;
  moves: AreaMoves;
  /** 動かしたあとの、録音のフォルダの中のファイル（録音のフォルダがなければ null） */
  recordings: string[] | null;
}

/** ゴミ箱の行の、新しい値 */
export interface TrashRecord {
  id: string;
  origin: string;
  note: string | null;
  companions: string[] | null;
}

export interface UnitRecord {
  phase: MovePhase;
  /** 続けて途中で止まった回数を数えるための、始めた回数（結果まで進んだら 0 に戻す） */
  starts: number;
  steps: MoveStep[];
  areas: AreaRecord[];
  /** この手順を作る前の areas（元に戻したら、これに戻す） */
  before: AreaRecord[];
  trash: TrashRecord[];
  /** 名前がぶつかったもの（知らせに出す文） */
  conflicts: string[];
  /** 動かしたあと、このフォルダのノートの文も直し終えたか（DB を前の控えに戻しても、あとから書いた文をもう一度直さないように、DB の外に覚える） */
  notesDone?: boolean;
  /** この手順を作ったときの控えのフォルダ */
  backup: string | null;
  updated_at: string;
}

export interface MoveRecord {
  version: 1;
  units: Record<string, UnitRecord>;
  /** 文を直したノートの、元の指紋といまの指紋（画面の保存していない書きかけが、開いたときの中身として覚えている値を直す） */
  noteHashes?: [before: string, after: string][];
  /** 中のパスを直せなかったノートと、中を読めなかったフォルダ（絶対パス。次の起動では、これだけを直す） */
  textsLeft?: string[];
}

const isRecord = (v: unknown): v is MoveRecord =>
  typeof v === "object" && v !== null && (v as MoveRecord).version === 1 && typeof (v as MoveRecord).units === "object" && (v as MoveRecord).units !== null;

export interface RecordFile {
  readonly record: MoveRecord;
  unit(key: string): UnitRecord | undefined;
  save(key: string, unit: UnitRecord): Promise<void>;
  addNoteHashes(pairs: readonly [before: string, after: string][]): Promise<void>;
  /** 単位 keys のノートの文を直し終えたことと、直せなかったノートを覚える */
  finishNotes(keys: readonly string[], left: readonly string[]): Promise<void>;
}

/** 記録を読む（ない・壊れていれば空から始める。壊れたものは別の名前で残す。古い名前と新しい名前のフォルダが両方ある形として、実物から手順を作り直せる） */
export async function openRecord(dataDir: string, now: () => number): Promise<RecordFile> {
  const file = path.join(dataDir, FOLDER_MOVE_FOLDER, RECORD_FILE);
  const text = await fs.readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  let record: MoveRecord = { version: 1, units: {} };
  if (text !== null) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // 下で、壊れたものとして残す
    }
    if (isRecord(parsed)) record = parsed;
    else await fs.rename(file, `${file}.broken-${now()}`);
  }
  const write = async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    const handle = await fs.open(temp, "w");
    try {
      await handle.writeFile(JSON.stringify(record));
      // 動かし始めてから電源が落ちても、記録だけが古いままにならないように
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temp, file);
  };
  return {
    record,
    unit: (key) => record.units[key],
    save: (key, unit) => {
      record.units[key] = unit;
      return write();
    },
    addNoteHashes: (pairs) => {
      record.noteHashes = [...(record.noteHashes ?? []), ...pairs];
      return write();
    },
    finishNotes: async (keys, left) => {
      if (keys.length === 0 && left.join("\n") === (record.textsLeft ?? []).join("\n")) return;
      for (const key of keys) record.units[key] = { ...record.units[key], notesDone: true };
      record.textsLeft = [...left];
      await write();
    },
  };
}
