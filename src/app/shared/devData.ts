// 開発版の保存先を作るときに製品版のデータを写す決まりの、機能の分（土台の seedDevData に渡す。メインと単体のコアの両方が同じものを渡す）
import type { meetingRecordingSettings } from "@shared/meetingRecording/settings";
import { FOLDER_MOVE_FOLDER } from "@shared/folderMove/types";
import { MEETING_RECORDING_DATA_FOLDER } from "@shared/meetingRecording/types";

/** 既定に戻す設定のキー（設定の表にあるキーだけを書けるように） */
type SettingKey = keyof typeof meetingRecordingSettings;

export const DEV_DATA_SEED_RULES = {
  // 会議の録音: 開発版が製品版の止まった録音を続けないよう、録音のフォルダ（区切り・ソケット・合言葉）を写さず、録音の表を空にする（子の表を先に）。
  // ほかのアプリの上でも効くキーは、製品版で変えたキーが写ると開発版と取り合うので既定に戻す
  // フォルダの引っ越し: 記録と済んだ印は製品版のフォルダのものなので写さず、開発版が自分のフォルダを見て引っ越す
  skip: [MEETING_RECORDING_DATA_FOLDER, FOLDER_MOVE_FOLDER],
  // 消えたフォルダの知らせ: 製品版のフォルダを見た結果なので空にし、開発版が見直す
  // AI の会話の片付け: 消すのを待つ会話・戻した会話・片付けの様子は製品版の仕事なので空にし、AI の置き場にある会話を待つゴミ箱の行も消す
  // （残すと、開発版が製品版の会話を消す）。写し元の表（session_sources）は、開発版の子チャットも同じ会話を指すので写す
  emptyTables: ["meeting_recording_note_ops", "meeting_recordings", "session_disposals", "restored_sessions", "session_cleanup_health", "note_missing_folders", "chat_returned_drafts"],
  // 作業場所を移す予約の残る送信待ちも消す（残すと、開発版が製品版の作りかけのワークツリーを片付ける・同じ名前で作る）
  deleteRows: [
    { table: "trash_items", where: "json_extract(details, '$.in_place') = 1" },
    { table: "meta", where: "key LIKE 'folder_move%'" },
    { table: "chat_outbox", where: "EXISTS (SELECT 1 FROM json_each(later) WHERE json_type(value, '$.move') = 'object')" },
  ],
  resetSettings: ["meeting_recording_hotkey"] satisfies SettingKey[],
};
