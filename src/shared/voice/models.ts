// この Mac で使う whisper のモデルの表（コアのダウンロード・設定の検証と、設定の画面が読む）
/**
 * この Mac で使える whisper のモデル（whisper.cpp の ggml 形式。Hugging Face の ggerganov/whisper.cpp から落とす）。
 * accuracy・speed は日本語の精度と速さの目安（1〜4。設定の画面で目盛りにして見せる）。
 * dtw は whisper-cli の --dtw に渡すモデルの型（語の時刻を声に合わせる。会議の録音の行と話者を合わせるのに使う）
 */
export const WHISPER_MODELS = [
  {
    id: "large-v3-turbo-q5_0",
    dtw: "large.v3.turbo",
    label: "large-v3-turbo（q5_0）",
    size_mb: 547,
    note: "速くて、日本語も高い精度で起こせます。large-v3-turbo を軽くしたもので、ほとんどの場合これで十分です。",
    accuracy: 3,
    speed: 3,
    recommended: true,
  },
  {
    id: "large-v3-turbo",
    dtw: "large.v3.turbo",
    label: "large-v3-turbo",
    size_mb: 1624,
    note: "いちばん精度が高い代わりに、大きくて少し遅くなります。メモリに余裕があるときに。",
    accuracy: 4,
    speed: 2,
    recommended: false,
  },
  {
    id: "small",
    dtw: "small",
    label: "small",
    size_mb: 488,
    note: "日本語はまずまずです。短い指示なら足ります。誤りが増えるので、精度を求めるなら上のモデルを。",
    accuracy: 2,
    speed: 3,
    recommended: false,
  },
  {
    id: "base",
    dtw: "base",
    label: "base",
    size_mb: 148,
    note: "軽くて速い代わりに、日本語の精度は低めです。英語や、試しに使うときに。",
    accuracy: 1,
    speed: 4,
    recommended: false,
  },
] as const;

export type WhisperModel = (typeof WHISPER_MODELS)[number];
export type WhisperModelId = WhisperModel["id"];

export const WHISPER_MODEL_IDS = WHISPER_MODELS.map((m) => m.id) as [WhisperModelId, ...WhisperModelId[]];

export const findWhisperModel = (id: string): WhisperModel | undefined => WHISPER_MODELS.find((m) => m.id === id);
