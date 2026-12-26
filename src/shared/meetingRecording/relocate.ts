// 見つからない録音のノートの場所を探し直す（前の Kickoff が録音を入れていたフォルダの名前が、過去のチャット・ノートのリンクに残っているため）。
// コア（AI の open_note）と画面（ノートのリンク・開いたノート）で同じに決め、あるかは呼ぶ側が確かめる
import { RECORDING_NOTE_FOLDER } from "./transcript";

/** 前の Kickoff が録音を入れていたフォルダの名前 */
export const OLD_RECORDING_NOTE_FOLDER = "録音";

/** 見つからないノートのパス（置き場のフォルダからの相対）の、いまの録音のフォルダでの場所（前の録音のフォルダの中でなければ []） */
export function relocatedRecordingPaths(path: string): string[] {
  const [root, ...rest] = path.split("/");
  return root === OLD_RECORDING_NOTE_FOLDER ? [[RECORDING_NOTE_FOLDER, ...rest].join("/")] : [];
}
