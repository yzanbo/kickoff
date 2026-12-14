import type { Kernel } from "@/foundation/core/kernel";
import type { SecretSaved, VoiceStatus } from "@shared/voice/types";
import type { BusEvent } from "@shared/foundation/contract";
import { ModelDownloads } from "./downloads";
import { transcribeLocal } from "./local";
import { findWhisperModel, WHISPER_MODELS } from "@shared/voice/models";
import { modelFile } from "./models";
import { transcribeOpenAi } from "./openai";
import { synthesizeOpenAi } from "./speech";
import { macUnreadyReason, voiceUnreadyReason } from "./readiness";
import { transcribeLocalTimed, type TimedSegment } from "./timed";
import { findVoiceTools, type VoiceTools } from "./tools";
import type { AudioInput, TimedOptions, TranscribeEngines } from "./types";
import { Invalid } from "@/foundation/core/errors";
import type { OsSpeech } from "./types";

interface VoiceServiceOptions {
  store: Pick<Kernel, "settings" | "secrets">;
  /** モデルの保存先（アプリの保存先の models/） */
  modelsDir: string;
  /** モデルのダウンロードの進み具合を画面へ配る */
  publish: (event: BusEvent) => void;
  /** OS の音声認識（設定の provider の macos。OS の API の speech。テストでは偽物） */
  speech: OsSpeech;
  /** テストで差し替える: 文字起こしの処理・コマンドの探し方・ダウンロードの fetch */
  engines?: TranscribeEngines;
  findTools?: () => Promise<VoiceTools>;
  fetch?: typeof fetch;
}

/** macOS の音声認識を確かめなかったとき（方法が local。macUnreadyReason は方法が macos のときだけ読む） */
const MAC_UNCHECKED = { helper: false, available: false, locale: null, installed: false };

/** 音声入力の文字起こし（設定の provider で、この Mac の whisper-cli・macOS の音声認識・OpenAI に振り分ける）と、モデルの管理 */
export class VoiceService {
  private readonly store: Pick<Kernel, "settings" | "secrets">;
  private readonly modelsDir: string;
  private readonly engines: TranscribeEngines;
  private readonly findTools: () => Promise<VoiceTools>;
  private readonly speech: OsSpeech;
  readonly downloads: ModelDownloads;

  constructor(opts: VoiceServiceOptions) {
    this.store = opts.store;
    this.modelsDir = opts.modelsDir;
    this.engines = opts.engines ?? { local: transcribeLocal, localTimed: (file, o) => transcribeLocalTimed(file, o), openai: (audio, o) => transcribeOpenAi(audio, o), speech: (text, o) => synthesizeOpenAi(text, o) };
    this.findTools = opts.findTools ?? findVoiceTools;
    this.speech = opts.speech;
    this.downloads = new ModelDownloads(
      opts.modelsDir,
      (id, download) => opts.publish({ type: "voice_model", id, download, downloaded: this.downloads.isDownloaded(id) }),
      opts.fetch,
    );
  }

  private keySaved = () => Boolean(this.store.secrets.get("openai_transcribe_key"));

  /** 準備の状態（設定の「音声入力」・マイクのボタン） */
  async status(): Promise<VoiceStatus> {
    const settings = this.store.settings.get();
    const [tools, macos] = await Promise.all([this.findTools(), this.speech.check(settings.voice_language)]);
    const keySaved = this.keySaved();
    const reason = voiceUnreadyReason({ settings, tools, modelDownloaded: this.downloads.isDownloaded(settings.voice_model), keySaved, macos });
    return {
      enabled: settings.voice_enabled,
      provider: settings.voice_provider,
      ready: reason === null,
      reason,
      local: {
        ...tools,
        models: WHISPER_MODELS.map((m) => ({
          ...m,
          downloaded: this.downloads.isDownloaded(m.id),
          download: this.downloads.state(m.id),
        })),
      },
      macos,
      openai: { key_saved: keySaved },
    };
  }

  /** 音声を文にする（language を省けば設定の言語。準備ができていなければ、その理由で 400。起こせなかったときも理由で 400） */
  async transcribe(audio: AudioInput, language?: string): Promise<string> {
    const settings = this.store.settings.get();
    const lang = language ?? settings.voice_language;
    const [tools, macos] = await Promise.all([this.findTools(), this.speech.check(lang)]);
    const key = this.store.secrets.get("openai_transcribe_key") ?? "";
    const reason = voiceUnreadyReason({ settings, tools, modelDownloaded: this.downloads.isDownloaded(settings.voice_model), keySaved: Boolean(key), macos });
    if (reason) throw new Invalid(reason);
    if (settings.voice_provider === "macos") return this.speech.transcribe(audio, lang);
    if (settings.voice_provider === "openai") {
      return this.engines.openai(audio, { key, baseUrl: settings.voice_openai_base_url, model: settings.voice_openai_model, language: lang });
    }
    return this.engines.local(audio, { whisper: tools.whisper!, ffmpeg: tools.ffmpeg!, model: modelFile(this.modelsDir, settings.voice_model), language: lang });
  }

  /** 会議の録音の方法・言語・モデルで起こせないときの理由（起こせるなら null。音声入力のオン・オフは見ない） */
  async timedUnreadyReason(opts: TimedOptions): Promise<string | null> {
    const [tools, macos] = await Promise.all([this.findTools(), opts.method === "macos" ? this.speech.check(opts.language) : null]);
    return macUnreadyReason({ method: opts.method, model: opts.model, tools, modelDownloaded: this.downloads.isDownloaded(opts.model), macos: macos ?? MAC_UNCHECKED });
  }

  /** 音声のファイルを時刻付きで起こす（会議の録音の区切り。準備ができていなければ理由で 400。起こせなかったときも理由で 400） */
  async transcribeTimed(file: string, opts: TimedOptions): Promise<TimedSegment[]> {
    const reason = await this.timedUnreadyReason(opts);
    if (reason) throw new Invalid(reason);
    if (opts.method === "macos") return this.speech.transcribeTimed(file, opts.language);
    const tools = await this.findTools();
    const dtw = findWhisperModel(opts.model)?.dtw ?? null;
    return this.engines.localTimed(file, { whisper: tools.whisper!, ffmpeg: tools.ffmpeg!, model: modelFile(this.modelsDir, opts.model), language: opts.language, dtw });
  }

  /** 音声モードの返答を OpenAI の声で読み上げた mp3（音声入力がオフ・API キーがなければ 400。この Mac の声は画面が直接使う） */
  async speak(text: string): Promise<Uint8Array> {
    const settings = this.store.settings.get();
    if (!settings.voice_enabled) throw new Invalid("音声入力がオフです。設定の「音声入力」でオンにしてください。");
    const key = this.store.secrets.get("openai_transcribe_key") ?? "";
    if (!key) throw new Invalid("OpenAI の API キーがありません。設定の「音声入力」で保存してください。");
    return this.engines.speech(text, { key, baseUrl: settings.voice_openai_base_url, voice: settings.voice_tts_openai_voice, speed: settings.voice_tts_rate });
  }

  /** OpenAI の API キーを保存する（空なら消す）。保存したかだけを返す */
  saveOpenAiKey(key: string): SecretSaved {
    this.store.secrets.set("openai_transcribe_key", key.trim());
    return { saved: this.keySaved() };
  }
}
