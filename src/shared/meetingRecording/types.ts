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

/** メニューバーの「会議の録音を始める」の入れ子のメニューの 1 行（コアが並べてメインへ送る。key は選んだ行を見分ける ID） */
export interface MeetingRecordingMenuPlace {
  key: string;
  label: string;
  place: MeetingRecordingPlace;
}

/** 録る音に選べるアプリ（いま動いている、Dock に出るアプリ。name は画面に出す名前） */
export interface MeetingRecordingApp {
  bundle_id: string;
  name: string;
}

/** 録る音（マイクのほかに録るもの）。none = マイクだけ / all = Mac の音すべて / app = 選んだアプリの音（bundle_id で見分け、name は画面に出す名前） */
export type MeetingRecordingSource = { kind: "none" } | { kind: "all" } | { kind: "app"; bundle_id: string; name: string };

/** まだ録ったことがないときの録る音（ノートの欄のメニュー・⌘K・キー・メニューバーで同じ。一覧の先頭の「Mac の音すべて」） */
export const FIRST_RECORDING_SOURCE: MeetingRecordingSource = { kind: "all" };

/** 会議の録音の状態（GET /api/meeting-recording） */
export interface MeetingRecordingStatus {
  /**
   * この起動で会議の録音を使えるか（録音のコマンドを起こすメインのない、コアだけの起動と、プロセスのタップがない macOS 14.2 より古い Mac では
   * false = 録音のボタンを出さない。録音の確かめは開発版でする）
   */
  available: boolean;
  /** 話者の人数を入れて分け直せるか（pyannote の道は macOS 14 で落ちる不具合があるので、macOS 15 以上だけ。false なら「人数を入れて分け直す」を出さない） */
  can_recount: boolean;
  /** 設定の方法・言語・モデルで録り始められるか（足りなければ、録音を始めずに理由と準備を案内する） */
  ready: boolean;
  /** 録り始められない理由（録り始められるなら null） */
  reason: string | null;
  /** いま録っている録音（なければ null。録音は同時に 1 つ） */
  current: MeetingRecordingSummary | null;
  /** 止めたあとの続きの途中の録音（保存・話者の分析・文字の起こし直し。ノートの一覧の印が読む。current とは重ならない） */
  after_stop: MeetingRecordingSummary[];
}

/**
 * 録音 1 回の様子。recording = 録っている / processing = 止めたあと、残りの区切りを起こして音声をノートの隣に置いている /
 * diarizing = 話者を分けている（初めてはモデルを落とす）/ done = 済んだ / no_speakers = 話者を付けられなかった（文は残る。「話者を分け直す」を出す）/
 * failed = 止めたあとの続きを扱えなかった（残した状態を読めない。区切りはノートの隣の「<ノートの名前>-区切り」に移した）
 */
export const MEETING_RECORDING_STATES = ["recording", "processing", "diarizing", "done", "no_speakers", "failed"] as const;
export type MeetingRecordingState = (typeof MEETING_RECORDING_STATES)[number];

/** 録り始める頼み（POST /api/meeting-recording/start） */
export interface MeetingRecordingStartRequest {
  place: MeetingRecordingPlace;
  source: MeetingRecordingSource;
}

/** 話者の情報（「話者の名前」の欄）。labels は分けた話者（話者 1〜）、names は付けた名前（付けていなければ入らない）、samples は声の見本の時刻（録音の頭からの ms） */
export interface MeetingRecordingSpeakers {
  labels: string[];
  names: Record<string, string>;
  samples: Record<string, number>;
  /** 側ごとに人数を入れて分け直したときの人数（任せたなら null） */
  counts: { mic: number | null; app: number | null };
}

/** 録音 1 回（画面に出す形） */
export interface MeetingRecordingSummary {
  id: number;
  place: MeetingRecordingPlace;
  /** ノートのフォルダからの相対パス */
  note_path: string;
  state: MeetingRecordingState;
  source: MeetingRecordingSource;
  /** 音声のファイルの並び（ノートの隣。2 本目からは続き。まだまとめていなければ duration_ms は null） */
  audio_files: { name: string; duration_ms: number | null }[];
  speakers: MeetingRecordingSpeakers | null;
  /** 止まった理由（RECORDER_STOP_REASONS。録音中・利用者が止めたときは null） */
  stop_reason: string | null;
  /** 話者を付けられなかった・起こせなかったときの理由（なければ null） */
  error: string | null;
  /** 答えを待つ問い（止め忘れ・会議の終わり。kind は RECORDER_QUESTION_KINDS。録音中だけ。なければ null） */
  question: { id: string; kind: string } | null;
  /** 録音中に出た知らせ（kind は RECORDER_NOTICE_KINDS。出た順。録音中だけ） */
  notices: { id: string; kind: string; detail: string | null }[];
  /** まだ起こせていない区切りの数（「起こし直す」を出す。0 なら出さない） */
  untranscribed: number;
  /** 済んだことの知らせ（上の行）を見終えたか（false なら大きく出す） */
  result_seen: boolean;
  /** 話者の分析を始めた時刻（分析中だけ。まだ始めていなければ null） */
  diarizing_since: string | null;
  started_at: string;
  ended_at: string | null;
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
