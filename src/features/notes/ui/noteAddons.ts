// notes ⇄ 上の機能の登録先 noteAddons: ノートの欄の見出しに置く操作・開いたノートの上の行・いま書かせない理由・後からの書き込みの受け取り・
// 書きかけを片付けた知らせ・閉じている間の書きかけへの当て直し。会議の録音（上の機能）が contributes.ts で 1 つだけ登録する（登録がなければ何も足さない）
import type { ComponentType } from "react";
import type { NoteArea } from "@shared/notes/areas";
import { definePoint } from "@/foundation/ui/points";

/** 開いたノート 1 つ（プロジェクトと置き場と、置き場のフォルダからの相対パス） */
export interface OpenNoteRef {
  projectId: number;
  area: NoteArea;
  path: string;
}

/**
 * ほかで当てた書き込み（後からの書き込み）。開いている編集の中身と、保存の元にも同じに当てる。edit は繰り返しても同じ結果になる書き換え、
 * from は当てる前のファイルの指紋（分からなければ null）、to は当てたあとのファイルの指紋（保存の元の指紋にする）
 */
export interface NotePatch {
  edit(text: string): string;
  from: string | null;
  to: string;
}

/** 開いたノートについて登録先が返すもの */
export interface NoteAddonState {
  /** いま書かせない理由（null は書ける。あれば見るだけの部品にする） */
  lock: string | null;
  /** 時刻のリンクで音声を鳴らせない理由（null は鳴らせる。録音中・音声をまとめている間など） */
  playBlock: string | null;
  /** ノートのチャットに送る指示を待たせる間の、「〇〇が終わったら」までの文（null は待たせない。チャットのコアの ChatNoteGate と同じ答え） */
  sendWait: string | null;
  /** 鳴らし終えた音声（置き場のフォルダからのパス）の次に続けて鳴らす音声（なければ null。会議の録音の続きの音声） */
  nextAudio(audio: string): string | null;
}

/** 開いたノートの上の行に渡すもの */
export interface NoteBannerProps extends OpenNoteRef {
  /** ノートのチャットを開いて、入力欄に text を足す（送るのは利用者。AI に見せないノート・隠しファイルでは null） */
  askChat: ((text: string) => void) | null;
  /** 音声のファイル（置き場のフォルダからの相対）を ms から鳴らす（声の見本） */
  play(audio: string, ms: number): void;
}

/** 欄の見出しに置く操作に渡すもの（title は欄の名前） */
export interface NoteSectionToolProps {
  projectId: number;
  area: NoteArea;
  title: string;
}

/** 一覧の行の印の種類（live = いま録っている / busy = 止めたあとの続きの途中）。並びが強い順（同じ行に重なったら前のものを出す） */
export const NOTE_ROW_MARKS = ["live", "busy"] as const;

/** 一覧の行に出す印（path は置き場のフォルダからの相対パス。label は乗せたときと読み上げの文） */
export interface NoteRowMark {
  path: string;
  kind: (typeof NOTE_ROW_MARKS)[number];
  label: string;
}

export interface NoteAddon {
  /** 欄の見出しの右に置く操作 */
  SectionTool: ComponentType<NoteSectionToolProps>;
  /** 開いたノートの見出しの下の行（出すものがなければ null を描く） */
  Banner: ComponentType<NoteBannerProps>;
  /** 開いたノートの様子を読み、そのノートへの後からの書き込みを onPatch で渡す（描くたびに呼ぶ hook） */
  useNote(note: OpenNoteRef, onPatch: (patch: NotePatch) => void): NoteAddonState;
  /** そのノートの書きかけを保存した・捨てた・後からの書き込みを当てた（fingerprint は残っている書きかけの元の指紋。書きかけがなければ null） */
  settled(note: OpenNoteRef, fingerprint: string | null): void;
  /**
   * 閉じている間の書きかけ（元の指紋 draftBase）を、ほかで変わったとして戻した: その後の後からの書き込み（当て直せなければ null）。
   * 当てると書きかけの元がいまのファイルになり、⌘S が 409 にならない
   */
  restore(note: OpenNoteRef, draftBase: string): Promise<NotePatch | null>;
  /** そのファイルが組になっているノート（会議の録音のノートの隣の音声なら、そのノートのパス。組でない・分からなければ null。ゴミ箱に入れる前の確かめに使う） */
  companionOf(file: OpenNoteRef): Promise<string | null>;
  /** その欄の一覧に出す行の印（描くたびに呼ぶ hook。中身が同じなら同じ配列を返す = 木を描き直させない） */
  useRowMarks(section: Pick<OpenNoteRef, "projectId" | "area">): readonly NoteRowMark[];
}

export const noteAddons = definePoint<NoteAddon>("noteAddons", { key: () => "addon" });

const NO_STATE: NoteAddonState = { lock: null, playBlock: null, sendWait: null, nextAudio: () => null };
const NO_MARKS: readonly NoteRowMark[] = [];
const NO_ADDON: NoteAddon = { SectionTool: () => null, Banner: () => null, useNote: () => NO_STATE, settled: () => {}, restore: async () => null, companionOf: async () => null, useRowMarks: () => NO_MARKS };

/** 登録された実装（登録は描く前に済んでいて、あとで変わらない。hook の名前にしない理由は files の filesGit.ts の filesGitImpl） */
export const noteAddonImpl = (): NoteAddon => noteAddons.items()[0] ?? NO_ADDON;

/** 開いたノートの様子（書かせない理由・鳴らせない理由）と、後からの書き込みの受け取り */
export function useNoteAddon(note: OpenNoteRef, onPatch: (patch: NotePatch) => void): NoteAddonState {
  return noteAddonImpl().useNote(note, onPatch);
}

/** その欄の一覧に出す行の印 */
export function useNoteRowMarks(section: Pick<OpenNoteRef, "projectId" | "area">): readonly NoteRowMark[] {
  return noteAddonImpl().useRowMarks(section);
}
