// 会議の録音の型と値の一覧（コア・画面で同じ）

/** データのフォルダの中の、会議の録音のフォルダの名前（区切りの音声・録音のコマンドとのソケット・合言葉を置く。コア・メイン・開発版の写しで同じ） */
export const MEETING_RECORDING_DATA_FOLDER = "meetingRecordings";

/**
 * 会議の録音の文字起こしの方法（local = この Mac の whisper-cli / macos = macOS の音声認識）。
 * OpenAI は出さない（会議の音声を Mac の外に出さない・時刻を返すモデルが止まるため）
 */
export const MEETING_RECORDING_METHODS = ["local", "macos"] as const;
export type MeetingRecordingMethod = (typeof MEETING_RECORDING_METHODS)[number];

export const MEETING_RECORDING_METHOD_LABELS: Record<MeetingRecordingMethod, string> = {
  local: "この Mac の Whisper",
  macos: "macOS の音声認識",
};

/** 話す言語（「自動」は出さない: 区切りごとに起こすので、自動だと区切りごとに言語が揺れるため。値は whisper に渡す言語コード） */
export const MEETING_RECORDING_LANGUAGES = ["ja", "en", "zh", "ko"] as const;
export type MeetingRecordingLanguage = (typeof MEETING_RECORDING_LANGUAGES)[number];

export const MEETING_RECORDING_LANGUAGE_LABELS: Record<MeetingRecordingLanguage, string> = {
  ja: "日本語",
  en: "英語",
  zh: "中国語",
  ko: "韓国語",
};

/**
 * 会議の録音の置き場所（ノートの欄）。notes = プロジェクトのノート / hidden = プロジェクトの AI に見せないノート / common = 共通のノート。
 * 前回の置き場所として覚えるのはこの形だけ（AI に見せない欄のノートのパスや名前は覚えない）
 */
export type MeetingRecordingPlace = { kind: "notes" | "hidden"; project_id: number } | { kind: "common" };

/** 録る音（マイクのほかに録るもの）。none = マイクだけ / all = Mac の音すべて / app = 選んだアプリの音（bundle_id で見分け、name は画面に出す名前） */
export type MeetingRecordingSource = { kind: "none" } | { kind: "all" } | { kind: "app"; bundle_id: string; name: string };

/** 会議の録音の状態（GET /api/meeting-recording） */
export interface MeetingRecordingStatus {
  /** 設定の方法・言語・モデルで録り始められるか（足りなければ、録音を始めずに理由と準備を案内する） */
  ready: boolean;
  /** 録り始められない理由（録り始められるなら null） */
  reason: string | null;
}

/**
 * コアがメインに録音のコマンドを起こさせる頼み（RPC の meetingRecording.spawn。起こすのはメインだけ: Kickoff の終了・コアが落ちたときの片付けで止めないため）。
 * id はコアが決める（区切りの置き場 <会議の録音のフォルダ>/<id>/ の名前）。watch はディスクの空きを見るほかの場所（ノートの置き場）、
 * place はメニューバーに出す置き場所の名前（「kickoff のノート」。どこに録っているかを録音中ずっと出すため）
 */
export interface MeetingRecordingSpawnRequest {
  id: string;
  source: MeetingRecordingSource;
  watch: string[];
  place: string;
}

/** 起こした結果（ok = 録音のコマンドとつながって録り始めたのを受けた。error は画面に出す文） */
export type MeetingRecordingSpawnResult = { ok: true; pid: number } | { ok: false; error: string };
