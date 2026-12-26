// 録音のノートを入れるフォルダの読み替え（本当の名前は英語、画面の名前は日本語。形は @shared/foundation/pathNames）
import type { PathNaming } from "@shared/foundation/pathNames";
import { RECORDING_NOTE_FOLDER } from "./transcript";

/** 録音のノートを入れるフォルダの画面の名前 */
export const RECORDING_FOLDER_LABEL = "_録音";

export const recordingPathNaming: PathNaming = {
  label: (path) => (path === RECORDING_NOTE_FOLDER ? RECORDING_FOLDER_LABEL : null),
  // 録音のノートの名前は日時で、それだけで分かるのでそのまま出す
  title: () => null,
};
