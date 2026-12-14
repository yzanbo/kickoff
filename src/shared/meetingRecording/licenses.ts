// 会議の録音の話者分離が使うもののライセンス（設定の「会議の録音」の一覧と、モデルを落とす前の案内が読む）。
// 同梱する部品（話者分離のコマンドに入る）と、初めて使うときに Hugging Face から利用者の Mac に落とすモデルを分けて並べる

/** ライセンスの 1 行。notice は求められる表示の文（原文のまま出す。なければ null） */
export interface MeetingRecordingLicense {
  name: string;
  /** 何に使うか */
  use: string;
  license: string;
  /** ライセンスの本文 */
  licenseUrl: string;
  /** 出どころ（リポジトリ・モデルカード） */
  sourceUrl: string;
  notice: string | null;
}

/** NVIDIA Open Model License が求める表示（配るときは「Notice」の文として本文の写しと一緒に渡す。Kickoff は落とす前の案内と一覧でそのまま出す） */
export const NVIDIA_NOTICE = "Licensed by NVIDIA Corporation under the NVIDIA Open Model License";

/** 話者分離のコマンドに同梱する部品 */
export const BUNDLED_LICENSES: readonly MeetingRecordingLicense[] = [
  {
    name: "FluidAudio",
    use: "話者分離の部品",
    license: "Apache-2.0",
    licenseUrl: "https://github.com/FluidInference/FluidAudio/blob/main/LICENSE",
    sourceUrl: "https://github.com/FluidInference/FluidAudio",
    notice: null,
  },
  {
    name: "fastcluster",
    use: "話者分離の部品の中の、声のまとめ方",
    license: "BSD 2-Clause",
    licenseUrl: "https://github.com/fastcluster/fastcluster/blob/master/LICENSE",
    sourceUrl: "https://github.com/fastcluster/fastcluster",
    notice: null,
  },
  {
    name: "VBx",
    use: "話者分離の部品の中の、声のまとめ方",
    license: "Apache-2.0",
    licenseUrl: "https://github.com/BUTSpeechFIT/VBx/blob/master/LICENSE",
    sourceUrl: "https://github.com/BUTSpeechFIT/VBx",
    notice: null,
  },
];

/** 停止のあと、初めて話者を分けるときに落とすモデル（約 235MB） */
export const SORTFORMER_LICENSE: MeetingRecordingLicense = {
  name: "Sortformer v2.1",
  use: "ふだん使う話者分離のモデル",
  license: "NVIDIA Open Model License",
  licenseUrl: "https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/",
  sourceUrl: "https://huggingface.co/nvidia/diar_streaming_sortformer_4spk-v2.1",
  notice: NVIDIA_NOTICE,
};

/** 「人数を入れて分け直す」を初めて使うときに落とすモデル（約 21MB） */
export const PYANNOTE_LICENSE: MeetingRecordingLicense = {
  name: "pyannote speaker-diarization-community-1",
  use: "人数を入れて分け直すときの話者分離のモデル",
  license: "CC-BY-4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  sourceUrl: "https://huggingface.co/pyannote/speaker-diarization-community-1",
  notice: "pyannote speaker-diarization-community-1 by pyannoteAI, licensed under CC-BY-4.0",
};

/** 一覧の並び（同梱する部品 → 落とすモデル） */
export const MEETING_RECORDING_LICENSES: readonly MeetingRecordingLicense[] = [...BUNDLED_LICENSES, SORTFORMER_LICENSE, PYANNOTE_LICENSE];
